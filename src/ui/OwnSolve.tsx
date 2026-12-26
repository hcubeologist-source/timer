import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { App } from '../app';
import { askReview } from '../coach/ask';
import { countTurns } from '../coach/cube';
import { Lesson } from '../coach/lesson';
import type { Review, ReviewQuestion } from '../coach/review';
import { summaryOf, takenAs, whyNoSteps } from '../coach/reviewWords';
import { readMoves } from '../coach/typed';
import { count } from '../core/count';
import { applyAlg, SOLVED, type Stickers } from '../core/cube3';
import { FACES } from '../core/cubeNet';
import { positions, readTurns } from '../core/recording';
import { HoldCard } from './HoldCard';
import { KnowButton, useChoices } from './Know';
import { LessonCube } from './LessonCube';
import { ScramblePhase } from './LessonView';
import { LiveCube } from './LiveCube';
import { ReviewView } from './ReviewView';
import { Scramble } from './Scramble';
import { useAppState, useCubePresence, useDevicePart } from './useApp';

/** What a smart cube recorded. `end` is how it was left, if it was not solved. */
interface Recorded {
  turns: string;
  end?: string;
  ms?: number;
}
interface Own {
  recorded: Recorded | null;
  typed: string;
  /** What was typed is being gone over. */
  isRead: boolean;
}
/** What somebody did with a scramble, for as long as the page is open. */
const kept = new Map<string, Own>();

/** Typing is not followed letter by letter. */
const SETTLED_MS = 180;

interface Asked {
  question: ReviewQuestion;
  review: Review | null;
}

/** The latest answer stays until the next one is there. */
function useReview(app: App, question: ReviewQuestion | null): Asked | null {
  const [asked, setAsked] = useState<Asked | null>(null);
  useEffect(() => {
    if (!question) return;
    let isOld = false;
    askReview(question).then(
      (review) => isOld || setAsked({ question, review }),
      (error) => {
        console.error(error);
        void app.checkVersion();
        if (!isOld) setAsked({ question, review: null });
      },
    );
    return () => void (isOld = true);
  }, [app, question]);
  return question && asked;
}

const parse = (text: string): { moves: string[]; wrong?: string } => {
  try {
    return { moves: readMoves(text) };
  } catch (error) {
    return { moves: [], wrong: (error as Error).message };
  }
};

interface Props {
  app: App;
  scramble: string;
  /** About the smart cube, at the bottom. */
  line: ReactNode;
  onSeeCoach: () => void;
}

/** Somebody solves the scramble their own way, and the coach goes over it. */
export function OwnSolve({ app, scramble, line, onSeeCoach }: Props) {
  const { goingOver, solves } = useAppState(app);
  const { sets, unknown } = useChoices();
  const [own, setOwn] = useState<Own>(() => {
    const solve = solves.find(({ id, turns, scramble: of }) => id === goingOver && turns !== undefined && of === scramble);
    const before = kept.get(scramble) ?? { recorded: null, typed: '', isRead: false };
    return solve ? { ...before, recorded: { turns: solve.turns!, end: solve.end, ms: solve.ms } } : before;
  });
  const [isTyping, setTyping] = useState(own.typed !== '' && !own.recorded);
  const [problem, setProblem] = useState<string | null>(null);
  const isHere = useCubePresence(app) === 'here';
  const stage = useDevicePart(app, ({ cube }) => cube.stage);
  const usesCube = isHere && !isTyping;
  const change = (own: Partial<Own>) => setOwn((before) => ({ ...before, ...own }));
  useEffect(() => void kept.set(scramble, own), [scramble, own]);

  useEffect(() => {
    if (!usesCube) return;
    app.devices.practise({
      onStart: () => {
        setProblem(null);
        change({ recorded: null });
      },
      onSolved: (ms, turns) => (turns ? change({ recorded: { turns, ms } }) : setProblem('Some turns of that solve got lost on the way from the cube, so it cannot be gone over.')),
    });
    return () => app.devices.practise(null);
  }, [app, usesCube]);

  const scrambled = useMemo(() => {
    try {
      return applyAlg(SOLVED, scramble);
    } catch {
      return null; // an imported scramble can be in another notation
    }
  }, [scramble]);
  const { recorded, typed, isRead } = own;
  const [settled, setSettled] = useState(typed);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(typed), SETTLED_MS);
    return () => clearTimeout(timer);
  }, [typed]);
  const { moves, wrong } = useMemo(() => parse(settled), [settled]);

  const question = useMemo((): ReviewQuestion | null => {
    const known = { sets: sets['333'], unknown };
    if (recorded) {
      const turns = readTurns(recorded.turns)!;
      const end = recorded.end ? Uint8Array.from(recorded.end, (face) => FACES.indexOf(face)) : undefined;
      return { ...known, cube: positions(turns, end)[0], solve: { turns } };
    }
    return scrambled && countTurns(moves) > 0 ? { ...known, cube: scrambled, solve: { moves } } : null;
  }, [recorded, moves, scrambled, sets, unknown]);
  const asked = useReview(app, question);
  const review = asked?.review ?? null;

  const isShown = review !== null && asked!.question.cube === question?.cube && (recorded !== null || isRead);
  useEffect(() => {
    if (isShown) app.sawSolution();
  }, [app, isShown]);

  const know = <KnowButton app={app} event="333" />;
  const next = <button className="primary" onClick={() => app.nextScramble()}>Next scramble</button>;
  if (isShown) {
    return (
      <ReviewView
        key={recorded ? recorded.turns : settled} review={review} cube={asked!.question.cube} ms={recorded?.ms}
        note={review.taken && takenAs(review.taken, heldAfter(asked!.question.cube, review.taken))}
        head={<Scramble app={app} plain />} aside={know} onSeeCoach={onSeeCoach}
      >
        {recorded
          ? <button onClick={() => change({ recorded: null })}>Solve it again</button>
          : <button onClick={() => change({ isRead: false })}>Change my moves</button>}
        {next}
      </ReviewView>
    );
  }

  const type = <button className="quiet" onClick={() => setTyping(true)}>Type my moves instead</button>;
  const isSolving = stage === 'scrambled' || stage === 'solving';
  return (
    <>
      <section className="lesson" aria-label="Your solve">
        <Scramble app={app} plain={!usesCube || isSolving} />
        {usesCube ? (
          isSolving ? (
            <Solving
              app={app} isBegun={stage === 'solving'}
              onStop={() => {
                const sofar = app.devices.tracker.leave();
                if (sofar) change({ recorded: sofar });
                else setProblem('Some turns got lost on the way from the cube, so this solve cannot be gone over.');
              }}
            />
          ) : (
            <ScramblePhase
              app={app} then="Then solve it your own way. The coach only watches, and goes over it afterwards."
              fromHere="Solve it from here instead" onFromHere={() => app.devices.tracker.arm()}
            >
              {type}
            </ScramblePhase>
          )
        ) : scrambled ? (
          <Typed
            cube={scrambled} text={typed} moves={moves} wrong={wrong} review={typed === settled ? review : null}
            onChange={(typed) => change({ typed })} onRead={() => change({ isRead: true })}
          >
            {isHere && <button className="quiet" onClick={() => setTyping(false)}>Use my cube instead</button>}
          </Typed>
        ) : (
          <p className="muted thinking" role="status">The coach cannot read this scramble. Try the next one.</p>
        )}
        {problem && <p className="error problem" role="alert">{problem}</p>}
        {line}
      </section>
      <aside className="solution" aria-label="What the coach does">
        {know}
        <About usesCube={usesCube} />
      </aside>
    </>
  );
}

const heldAfter = (cube: Stickers, moves: readonly string[]) => applyAlg(cube, moves.join(' '));

/** The coach says nothing while somebody solves. */
function Solving({ app, isBegun, onStop }: { app: App; isBegun: boolean; onStop: () => void }) {
  return (
    <>
      <div className="stage-cube"><LiveCube app={app} /></div>
      <div className="now">
        <h2>{isBegun ? 'Your turn' : 'Scrambled. Solve it your own way'}</h2>
        <p className="muted" role="status">{isBegun ? 'The coach is watching and goes over it once the cube is solved.' : 'Take your time to look. It begins with your first turn, and nothing is timed for your averages.'}</p>
        {isBegun && <div className="row"><button onClick={onStop}>I am stuck. Go over it so far</button></div>}
      </div>
    </>
  );
}

interface TypedProps {
  cube: Stickers;
  text: string;
  moves: string[];
  /** What is not a move. */
  wrong?: string;
  review: Review | null;
  onChange: (text: string) => void;
  onRead: () => void;
  children: ReactNode;
}

/** For everybody without a smart cube. The cube on screen shows where the moves lead, so mistakes show at once. */
function Typed({ cube, text, moves, wrong, review, onChange, onRead, children }: TypedProps) {
  const all = review?.moves ?? moves;
  const lesson = useMemo(() => {
    const step = { id: 'll' as const, part: -1, name: '', moves: all, facts: {} };
    const made = new Lesson({ style: 'easy', hold: 0, bottom: 3, steps: [step], turns: 0, rotations: 0, beats: 0, price: 0, fresh: [] }, cube);
    made.goTo(all.length);
    return made;
  }, [cube, all]);
  const says = wrong ? `“${wrong}” is not a move.`
    : moves.length === 0 ? 'Scramble it with white on top and green in front, solve it, and write down every turn.'
    : !review ? ''
    : review.steps.length === 0 ? whyNoSteps(review)
    : review.isSolved ? `Solved in ${count(review.turns, 'turn')}.`
    : summaryOf(review)[0];
  const isReady = review !== null && !wrong && countTurns(moves) > 0;
  return (
    <>
      <div className="stage-cube">
        <HoldCard cube={lesson.guide.cubes[all.length]} goesBy="top" />
        <LessonCube lesson={lesson} size={3} hasArrow={false} isLive={false} />
      </div>
      <form
        className="now typed"
        onSubmit={(event) => {
          event.preventDefault();
          if (isReady) onRead();
        }}
      >
        <label htmlFor="own-moves"><h2>Type how you solved it</h2></label>
        <textarea
          id="own-moves" rows={3} value={text} spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete="off"
          placeholder="x2 D' F R2 D  U R U' R' …" aria-invalid={wrong !== undefined} aria-describedby="own-moves-says"
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && isReady) onRead();
          }}
        />
        <p id="own-moves-says" className={wrong ? 'error' : 'muted'} role="status">{says}</p>
        <div className="row">
          <button type="submit" className="primary" disabled={!isReady}>Go over my solve</button>
          {children}
        </div>
      </form>
    </>
  );
}

const About = ({ usesCube }: { usesCube: boolean }) => (
  <div className="about-review">
    <h2>What you get</h2>
    <ul>
      <li>A grade for the cross, each pair, OLL and PLL, from brilliant to blunder.</li>
      <li>What was good, and which step to work on first.</li>
      <li>Turns that did nothing, struck out.</li>
      <li>An easier way from the very place you were in, on your own solve and not another one.</li>
      {usesCube && <li>How long you looked before each step.</li>}
    </ul>
    {!usesCube && (
      <>
        <h2>How to write it</h2>
        <ul>
          <li><b>R U' F2</b> for the sides, <b>r</b> or <b>Rw</b> for two layers, <b>M</b> for the middle.</li>
          <li><b>x y z</b> when you turn the whole cube, at the start too.</li>
          <li>Half a solve is fine. The coach goes over it up to there.</li>
        </ul>
      </>
    )}
  </div>
);
