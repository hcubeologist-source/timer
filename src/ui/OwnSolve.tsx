import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { App } from '../app';
import { askReview } from '../coach/ask';
import { countTurns } from '../coach/cube';
import { holdIndexOf, rotationBetween, upright } from '../coach/guide';
import { isSolvedAs, takenFor } from '../coach/positions';
import type { Review, ReviewQuestion } from '../coach/review';
import { summaryOf, takenAs, whyNoSteps } from '../coach/reviewWords';
import { isCube3, isLikeCube3, type CoachEvent } from '../coach/sets';
import { SCRAMBLED } from '../coach/tutor';
import { kindOf, readMoves, withoutScramble } from '../coach/typed';
import { walkOf } from '../coach/walk';
import { count } from '../core/count';
import type { Stickers } from '../core/cube3';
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
/** What somebody did with a scramble of an event, for as long as the page is open. */
const kept = new Map<string, Own>();

/** Typing is not followed letter by letter. */
const SETTLED_MS = 180;

interface Asked {
  question: ReviewQuestion;
  review: Review | null;
}

/** The last answer, for somebody who looks at something else and comes back. */
let latest: { key: string; review: Review } | null = null;

/** The latest answer stays until the next one is there. */
function useReview(app: App, question: ReviewQuestion | null): Asked | null {
  const [asked, setAsked] = useState<Asked | null>(null);
  useEffect(() => {
    if (!question) return;
    const key = JSON.stringify(question);
    if (latest?.key === key) return setAsked({ question, review: latest.review });
    let isOld = false;
    askReview(question).then(
      (review) => {
        latest = { key, review };
        if (!isOld) setAsked({ question, review });
      },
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

const parse = (text: string, event: CoachEvent, scramble: string): { moves: string[]; wrong?: string } => {
  try {
    return { moves: readMoves(withoutScramble(text, scramble), kindOf(event)!) };
  } catch (error) {
    return { moves: [], wrong: (error as Error).message };
  }
};

/** Going over a 4x4 takes seconds, so that waits until somebody asks for it. */
const isSlow = (event: CoachEvent) => event === '444';

/** The puzzle after the scramble. The coach has a small cube upright, with the turns that get it to how it is held. */
function scrambledFor(event: CoachEvent, scramble: string): { cube: Stickers; held: string[] } | null {
  try {
    const cube = SCRAMBLED[event](scramble);
    return isLikeCube3(event) ? { cube: upright(cube), held: rotationBetween(0, holdIndexOf(cube)) } : { cube, held: [] };
  } catch {
    return null; // an imported scramble can be in another notation
  }
}

interface Props {
  app: App;
  event: CoachEvent;
  scramble: string;
  /** About the smart cube, at the bottom. */
  line: ReactNode;
  onSeeCoach: () => void;
}

/** Somebody solves the scramble their own way, and the coach goes over it. */
export function OwnSolve({ app, event, scramble, line, onSeeCoach }: Props) {
  const { goingOver, solves } = useAppState(app);
  const { sets, unknown, hand, inRounds, firstSlice, centreOrder } = useChoices();
  const place = `${event} ${scramble}`;
  const [own, setOwn] = useState<Own>(() => {
    const solve = !isCube3(event) ? undefined : solves.find(({ id, turns, scramble: of }) => id === goingOver && turns !== undefined && of === scramble);
    const before = kept.get(place) ?? { recorded: null, typed: '', isRead: false };
    return solve ? { ...before, recorded: { turns: solve.turns!, end: solve.end, ms: solve.ms } } : before;
  });
  const [isTyping, setTyping] = useState(own.typed !== '' && !own.recorded);
  const [problem, setProblem] = useState<string | null>(null);
  const isHere = useCubePresence(app) === 'here';
  const stage = useDevicePart(app, ({ cube }) => cube.stage);
  const hasCube = isHere && isCube3(event);
  const usesCube = hasCube && !isTyping;
  const change = (own: Partial<Own>) => setOwn((before) => ({ ...before, ...own }));
  useEffect(() => void kept.set(place, own), [place, own]);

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

  const scrambled = useMemo(() => scrambledFor(event, scramble), [event, scramble]);
  const { recorded, typed, isRead } = own;
  const [settled, setSettled] = useState(typed);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(typed), SETTLED_MS);
    return () => clearTimeout(timer);
  }, [typed]);
  const { moves, wrong } = useMemo(() => parse(settled, event, scramble), [settled, event, scramble]);
  const isWanted = isRead || !isSlow(event);

  const question = useMemo((): ReviewQuestion | null => {
    const known = { event, sets: sets[event], unknown, hand, inRounds, firstSlice, centreOrder };
    if (recorded) {
      const turns = readTurns(recorded.turns)!;
      const end = recorded.end ? Uint8Array.from(recorded.end, (face) => FACES.indexOf(face)) : undefined;
      return { ...known, cube: positions(turns, end)[0], solve: { turns } };
    }
    return scrambled && isWanted && countTurns(moves) > 0 ? { ...known, cube: scrambled.cube, solve: { moves: [...scrambled.held, ...moves] } } : null;
  }, [event, recorded, moves, scrambled, sets, unknown, hand, inRounds, firstSlice, centreOrder, isWanted]);
  const asked = useReview(app, question);
  // Somebody who changes what they know sees the old answer until the new one is there, but never one about other moves.
  const isCurrent = asked !== null && question !== null && (asked.question === question || JSON.stringify(asked.question.solve) === JSON.stringify(question.solve));
  const review = isCurrent ? asked.review : null;

  const isShown = review !== null && asked!.question.cube === question?.cube && (recorded !== null || (isRead && typed === settled));
  useEffect(() => {
    if (isShown) app.sawSolution();
  }, [app, isShown]);

  const know = <KnowButton app={app} event={event} />;
  const next = <button className="primary" onClick={() => app.nextScramble()}>Next scramble</button>;
  if (isShown) {
    return (
      <ReviewView
        key={recorded ? recorded.turns : settled} event={event} scramble={scramble} review={review} cube={asked!.question.cube} ms={recorded?.ms}
        note={review.taken && takenAs(review.taken, asked!.question.cube, event)}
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
            event={event} cube={scrambled.cube} held={scrambled.held} text={typed} moves={moves} wrong={wrong} review={typed === settled ? review : null}
            isReading={isRead && !isCurrent} hasFailed={isCurrent && !review}
            onChange={(typed) => change({ typed, isRead: false })} onRead={() => change({ isRead: true })}
          >
            {hasCube && <button className="quiet" onClick={() => setTyping(false)}>Use my cube instead</button>}
          </Typed>
        ) : (
          <p className="muted thinking" role="status">The coach cannot read this scramble. Try the next one.</p>
        )}
        {problem && <p className="error problem" role="alert">{problem}</p>}
        {line}
      </section>
      <aside className="solution" aria-label="What the coach does">
        {know}
        <About event={event} usesCube={usesCube} />
      </aside>
    </>
  );
}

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
  event: CoachEvent;
  cube: Stickers;
  /** How the scramble left it held, as turns of the whole cube. */
  held: string[];
  text: string;
  moves: string[];
  /** What is wrong with them. */
  wrong?: string;
  /** Not there yet for a puzzle that takes long. */
  review: Review | null;
  /** The coach is going over it. */
  isReading: boolean;
  hasFailed: boolean;
  onChange: (text: string) => void;
  onRead: () => void;
  children: ReactNode;
}

const EXAMPLES: Record<CoachEvent, string> = {
  '333': "x2 D' F R2 D  U R U' R' …", '333oh': "x2 D' F R2 D  U R U' R' …", '222': "y R U' R2 F  U R U2 R' …", '444': "Rw U2 Fw' R2  U 3Rw U' …", pyram: "R' L U' B  U R' L R …  r' b", skewb: "z2 r' B R r'  y R' F R F' …",
};

/** For everybody without a smart cube. The puzzle on screen shows where the moves lead, so mistakes show at once. */
function Typed({ event, cube, held, text, moves, wrong, review, isReading, hasFailed, onChange, onRead, children }: TypedProps) {
  const own = useMemo(() => {
    const written = [...held, ...moves];
    return [...(takenFor(event, cube, written) ?? []), ...written];
  }, [event, cube, held, moves]);
  const all = review?.moves ?? own;
  const lesson = useMemo(() => {
    const made = walkOf(event, [{ id: 'll', part: -1, name: '', moves: all, facts: {} }], cube);
    made.goTo(all.length);
    return made;
  }, [event, cube, all]);
  const says = wrong ? wrong
    : hasFailed ? 'The coach could not go over this one.'
    : moves.length === 0 ? `Scramble it with ${event === 'pyram' ? 'yellow underneath' : 'white on top'} and green in front, solve it, and write down every turn.`
    : isReading && isSlow(event) ? 'Going over it. A 4x4 takes a few seconds.'
    : !review && isSolvedAs(event, lesson.cubes.at(-1)!) ? `Solved in ${count(countTurns(moves), 'turn')}.`
    : !review ? (isSlow(event) ? 'Not solved yet. The coach goes over it as far as it goes.' : '')
    : review.steps.length === 0 ? whyNoSteps(review, event)
    : review.isSolved ? `Solved in ${count(review.turns, 'turn')}.`
    : summaryOf(review)[0];
  // It can be pressed before the coach is through, and opens as soon as it is.
  const isReady = !isReading && !wrong && countTurns(moves) > 0;
  const now = lesson.heldAt(all.length);
  return (
    <>
      <div className="stage-cube">
        {now && <HoldCard cube={now} event={event} goesBy="top" />}
        <LessonCube lesson={lesson} hasArrow={false} isLive={false} />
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
          placeholder={EXAMPLES[event]} aria-invalid={wrong !== undefined} aria-describedby="own-moves-says"
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && isReady) onRead();
          }}
        />
        <p id="own-moves-says" className={wrong ? 'error' : 'muted'} role="status">{says}</p>
        <div className="row">
          <button type="submit" className="primary" disabled={!isReady}>{isReading && isSlow(event) ? 'Going over it…' : 'Go over my solve'}</button>
          {children}
        </div>
      </form>
    </>
  );
}

/** What gets a grade, and how to write it down. */
interface AboutEvent { graded: string; moves: ReactNode; whole: ReactNode }
const CUBE3: AboutEvent = {
  graded: 'the cross, each pair, OLL and PLL, or ZBLS and ZBLL and the like',
  moves: <><b>R U' F2</b> for the sides, <b>r</b> or <b>Rw</b> for two layers, <b>M</b> for the middle.</>, whole: <><b>x y z</b> when you turn the whole cube, at the start too.</>,
};
const ABOUT: Record<CoachEvent, AboutEvent> = {
  '333': CUBE3,
  '333oh': CUBE3,
  '222': { graded: 'the first side or layer, OLL and PBL, or one look for all of it', moves: <><b>R U' F2</b> for the sides, <b>L D B</b> as well.</>, whole: <><b>x y z</b> when you turn the whole cube, at the start too.</> },
  '444': {
    graded: 'the centres, the cross, the edges, each pair, OLL and PLL, with Yau or Reduction',
    moves: <><b>R U' F2</b> for the sides, <b>Rw</b> or <b>r</b> for two layers, <b>3Rw</b> for three, <b>2R</b> for the second one alone.</>, whole: <><b>x y z</b> when you turn the whole cube, at the start too.</>,
  },
  pyram: { graded: 'the V, the edge after it and the last algorithm', moves: <><b>R U' L B'</b> for big turns, <b>r u' l b'</b> for the tips.</>, whole: <><b>y</b> when you turn the whole Pyraminx, or <b>[R]</b> to turn it about another corner.</> },
  skewb: {
    graded: 'the first side, OLL and PLL, or one look for all of it',
    moves: <><b>R F L B</b> for the corners on top, <b>r f l b</b> for the ones underneath, <b>S</b> and <b>H</b> for the hammers. Or <b>R U L B</b> as in a scramble.</>,
    whole: <><b>x y z</b> when you turn the whole Skewb, at the start too.</>,
  },
};

const About = ({ event, usesCube }: { event: CoachEvent; usesCube: boolean }) => (
  <div className="about-review">
    <h2>What you get</h2>
    <ul>
      <li>A grade for {ABOUT[event].graded}, from brilliant to blunder.</li>
      <li>What was good, and which step to work on first.</li>
      <li>Turns that did nothing, struck out.</li>
      <li>An easier way from the very place you were in, on your own solve and not another one.</li>
      {usesCube && <li>How long you looked before each step.</li>}
    </ul>
    {!usesCube && (
      <>
        <h2>How to write it</h2>
        <ul>
          <li>{ABOUT[event].moves}</li>
          <li>{ABOUT[event].whole}</li>
          <li>Half a solve is fine. The coach goes over it up to there.</li>
        </ul>
      </>
    )}
  </div>
);
