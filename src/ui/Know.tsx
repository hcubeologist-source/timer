import { useMemo, useState, useSyncExternalStore } from 'react';
import type { App } from '../app';
import { choices, choose, know } from '../coach/choices';
import { caseId, casesOf, is4x4, isPyraminx, listsOf, type Case, type ListId } from '../coach/lists';
import { boxOf, pictureOf } from '../coach/pictures';
import { basics, COACH_EVENTS, isCube3, OPTIONAL, SETS, type CoachEvent, type SetId } from '../coach/sets';
import { COLOURS, parityName } from '../coach/words';
import { count } from '../core/count';
import { FACES } from '../core/cubeNet';
import { Segments, Switch } from './Controls';
import { Icon } from './Icon';

export const useChoices = () => useSyncExternalStore(choices.subscribe, choices.get);

export const listOfWords = (words: readonly string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

/** What each set that can be added is good for. */
const ABOUT: Partial<Record<SetId, string>> = {
  keyhole: 'A corner or edge goes in alone, through a slot that is still open',
  xcross: 'The cross and a pair, planned together',
  coll: 'All corners on top at once, when the edges are right',
  wv: 'A last pair that is joined goes in and makes the top flat',
  sv: 'The same for a pair that goes in the other way',
  zbls: 'Any last pair, and the edges on top come out right',
  zbll: 'The whole last layer at once, when the edges are right',
  vls: 'A last pair that is joined, whatever the edges on top',
  cll: 'A whole layer first, then the rest at once',
  'eg-1': 'The same from a face with one pair of corners that matches',
  'eg-2': 'And from a face with none that matches',
  'leg-1': 'EG-1 with the matching pair on the left',
  tcll: 'From a layer with one corner twisted',
  'pyraminx-l4e': 'The last four edges at once, straight after the V',
  'pyraminx-l3e': 'After the V the edge at the back, then the last three at once',
  'skewb-advanced': 'After the first side everything at once, with sledgehammers and hedgeslammers only',
  'skewb-ns': 'The same cases with fewer turns, mostly R, r, B and b',
  '4x4-oll-parity': 'OLL and parity at once where there is a case for it. Without it, parity goes first and OLL after it',
  '4x4-pll-parity': 'PLL and parity at once. Without it, parity goes first and PLL after it',
};

const useKnown = () => {
  const { unknown } = useChoices();
  return useMemo(() => {
    const out = new Set(unknown);
    return (list: ListId) => casesOf(list).filter(({ name }) => !out.has(caseId(list, name))).length;
  }, [unknown]);
};

/** The colours to begin on, which are not the same for every puzzle. */
function useColours(event: CoachEvent) {
  const { colours, sides } = useChoices();
  return event === 'pyram'
    ? { own: sides, all: [3, 2, 5, 1], set: (sides: number[]) => choose({ sides }) }
    : { own: colours, all: [0, 3, 2, 5, 1, 4], set: (colours: number[]) => choose({ colours }) };
}
const COLOUR_NAME: Record<CoachEvent, string> = { '333': 'Cross colour', '333oh': 'Cross colour', '222': 'First colour', '444': 'Cross colour', pyram: 'First side', skewb: 'First side' };

/** Whether it ends with OLL and PLL. */
const isLikeThree = (event: CoachEvent) => isCube3(event) || event === '444';
/** What everything else falls back on, where there is only one way to do it. */
const BASIC: Partial<Record<CoachEvent, { name: string; about: string }>> = {
  '222': { name: 'Ortega', about: 'A face, then OLL and PBL. For when nothing else fits.' },
  skewb: { name: "Sarah's Intermediate", about: 'One side with everything round it, then the top and then the four centres round the side. For when nothing else fits.' },
  pyram: { name: 'Last layer', about: 'One side with everything round it, then the three edges on top. For when nothing else fits.' },
};

/** In a few words, what the coach goes by. Opens the dialog below. */
export function KnowButton({ app, event }: { app: App; event: CoachEvent }) {
  const { sets, unknown, hand, method, inRounds, firstSlice, centreOrder } = useChoices();
  const { own: colours } = useColours(event);
  const own = sets[event];
  const extra = OPTIONAL[event].filter((set) => own.includes(set) && set !== 'full-oll' && set !== 'full-pll').map((set) => SETS[set]);
  const main = isLikeThree(event) ? [own.includes('full-oll') ? 'Full OLL' : '2-look OLL', own.includes('full-pll') ? 'full PLL' : '2-look PLL'] : [BASIC[event]!.name];
  const isYau = method === 'yau';
  const ways = event !== '444' ? [] : [...(isYau && inRounds ? ['3-2-3'] : []), ...(isYau && inRounds && firstSlice !== 'any' ? [`${firstSlice} first`] : []), ...(centreOrder !== 'any' ? [centreOrder] : [])];
  const lists = own.flatMap(listsOf);
  const missing = unknown.filter((id) => lists.includes(id.slice(0, id.indexOf(':')) as ListId)).length;
  return (
    <button className="know-button" onClick={() => app.open({ type: 'know' })}>
      <span className="know-colours" aria-label={`${isLikeThree(event) ? 'Cross' : 'Starts'} on ${listOfWords(colours.map((face) => COLOURS[face]))}`}>
        {colours.map((face) => <i key={face} data-face={FACES[face]} />)}
      </span>
      <span className="grow">
        <b>What you know</b>
        <span className="muted">{ways.length > 0 && `${ways.join(', ')}. `}{listOfWords([...main, ...extra])}{missing > 0 && `, without ${count(missing, 'case')}`}{event === '333oh' && `, with the ${hand} hand`}</span>
      </span>
      <span className="change">Change</span>
    </button>
  );
}

/** 4x4: the method alone. The rest of it is among the things somebody knows. */
export function MethodPick() {
  const { method } = useChoices();
  return (
    <div className="method-pick">
      <Segments label="Method" options={[['yau', 'Yau'], ['redux', 'Reduction']]} value={method} onChange={(method) => choose({ method })} />
    </div>
  );
}

/** 4x4: how to get to a 3x3. */
function MethodChoice() {
  const { method, inRounds, firstSlice, centreOrder, colours } = useChoices();
  return (
    <div className="method-choice">
      <Segments label="Method" options={[['yau', 'Yau'], ['redux', 'Reduction']]} value={method} onChange={(method) => choose({ method })} />
      {method === 'yau' && (
        <label title="The last eight edges in three goes: three, two and three. Without it, in whatever order is easiest.">
          <span>3-2-3 edge pairing</span>
          <Switch label="3-2-3 edge pairing" value={inRounds} onChange={(inRounds) => choose({ inRounds })} />
        </label>
      )}
      {method === 'yau' && inRounds && (
        <div className="first-slice" title="The turn of the two upper layers that the first three edges begin with. With Uw you look at the front left and put edges in on the right, with Uw' the other way round.">
          <span>Start with</span>
          <Segments label="Start 3-2-3 with" options={[['any', 'Either'], ['Uw', 'Uw'], ["Uw'", "Uw'"]]} value={firstSlice} onChange={(firstSlice) => choose({ firstSlice })} />
        </div>
      )}
      {colours.some((face) => face % 3 === 0) && (
        <div className="first-slice" title="The order of the last four centres with a white or yellow cross. With BOGR blue comes after red, and then orange and green. With BRGO green comes after red, and then orange and blue.">
          <span>Last four centres</span>
          <Segments label="Order of the last four centres" options={[['any', 'Either'], ['BOGR', 'BOGR'], ['BRGO', 'BRGO']]} value={centreOrder} onChange={(centreOrder) => choose({ centreOrder })} />
        </div>
      )}
    </div>
  );
}

/** Everything the coach should know about somebody, in one place. */
export function Know({ event }: { event: CoachEvent }) {
  const { sets, hand } = useChoices();
  const { own: colours, all: everyColour, set: setColours } = useColours(event);
  const known = useKnown();
  const [open, setOpen] = useState<SetId | null>(null);
  const own = sets[event];
  const setOn = (set: SetId, on: boolean) => {
    const { sets } = choices.get();
    choose({ sets: { ...sets, [event]: [...sets[event].filter((other) => other !== set), ...(on ? [set] : [])] } });
  };
  if (open) return <Cases set={open} onBack={() => setOpen(null)} />;

  const toggleColour = (face: number) => {
    const next = colours.includes(face) ? colours.filter((other) => other !== face) : [...colours, face];
    if (next.length > 0) setColours(next);
  };
  const casesButton = (set: SetId) => {
    const lists = listsOf(set);
    if (lists.length === 0) return null;
    const all = lists.reduce((sum, list) => sum + casesOf(list).length, 0);
    const mine = lists.reduce((sum, list) => sum + known(list), 0);
    return (
      <button className="cases-button" onClick={() => setOpen(set)}>
        {mine === all ? `All ${all} cases` : `${mine} of ${all} cases`} <Icon name="next" />
      </button>
    );
  };
  const extras = OPTIONAL[event].filter((set) => set !== 'full-oll' && set !== 'full-pll');
  return (
    <div className="know">
      <section className="know-row">
        <div>
          <b>{COLOUR_NAME[event]}</b>
          <p className="muted">Pick more than one if you are colour neutral.</p>
        </div>
        <div className="colours" role="group" aria-label={COLOUR_NAME[event]}>
          {everyColour.map((face) => (
            <button key={face} aria-pressed={colours.includes(face)} aria-label={COLOURS[face]} title={COLOURS[face]} data-face={FACES[face]} onClick={() => toggleColour(face)}>
              <i />
            </button>
          ))}
        </div>
      </section>
      {event === '333oh' && (
        <section className="know-row">
          <div>
            <b>Hand you solve with</b>
            <p className="muted">Of all the ways to do a case, the coach shows the one that is easiest with this hand.</p>
          </div>
          <Segments label="Hand you solve with" options={[['left', 'Left'], ['right', 'Right']]} value={hand} onChange={(hand) => choose({ hand })} />
        </section>
      )}
      {event === '444' && (
        <section className="know-row">
          <div>
            <b>Method</b>
            <p className="muted">Yau makes the cross on the way, and with 3-2-3 its last eight edges go in three rounds: three lined up in the middle, then two, then three. Reduction does all centres first, then the edges two at a time.</p>
          </div>
          <MethodChoice />
        </section>
      )}
      {isLikeThree(event) ? (
        ([['OLL', '2-look-oll', 'full-oll'], ['PLL', '2-look-pll', 'full-pll']] as const).map(([name, basic, full]) => {
          const isFull = own.includes(full);
          return (
            <section className="know-row" key={name}>
              <b>{name}</b>
              <div className="row">
                <Segments label={name} options={[['basic', '2-look'], ['full', `Full, ${casesOf(full).length}`]]} value={isFull ? 'full' : 'basic'} onChange={(value) => setOn(full, value === 'full')} />
                {casesButton(isFull ? full : basic)}
              </div>
            </section>
          );
        })
      ) : (
        <section className="know-row">
          <div>
            <b>{BASIC[event]!.name}</b>
            <p className="muted">{BASIC[event]!.about}</p>
          </div>
          {casesButton(basics(event)[0])}
        </section>
      )}
      <h3>{isLikeThree(event) ? 'Only if you know them' : 'More sets'}</h3>
      <ul className="know-extras">
        {extras.map((set) => (
          <li key={set}>
            <Switch label={SETS[set]} value={own.includes(set)} onChange={(on) => setOn(set, on)} />
            <div>
              <b>{SETS[set]}</b>
              <p className="muted">{ABOUT[set]}</p>
            </div>
            {own.includes(set) && casesButton(set)}
          </li>
        ))}
      </ul>
    </div>
  );
}

const shortName = (name: string, list: ListId) => is4x4(list) ? parityName(name) : name.replace(/^OLL \d+ - /, '').replace(/^(Ortega OLL|PBL|CLL|EG-1|EG-2|LEG-1|TCLL[+-]) \d+ - /, '').replace(/^(ZBLL|COLL|VLS|WV|SV) /, '').replace(/ Edges$/, '');

export function CasePicture({ list, alg }: { list: ListId; alg: string }) {
  const paths = useMemo(() => pictureOf(list, alg), [list, alg]);
  return (
    <svg className="case-picture" viewBox={boxOf(list)} aria-hidden="true">
      {paths.map(([face, d, kind]) => <path key={`${kind} ${face}`} className={kind} data-face={face || undefined} d={d} />)}
    </svg>
  );
}

/** Every case of a set, to press the ones that are not known. */
function Cases({ set, onBack }: { set: SetId; onBack: () => void }) {
  const { unknown } = useChoices();
  const out = new Set(unknown);
  const isBasic = COACH_EVENTS.some((event) => basics(event).includes(set));
  const lists = listsOf(set).map((list) => {
    const groups = new Map<string, Case[]>();
    for (const one of casesOf(list)) groups.set(one.group, [...(groups.get(one.group) ?? []), one]);
    return { list, groups: [...groups] };
  });
  const ids = lists.flatMap(({ list }) => casesOf(list).map(({ name }) => caseId(list, name)));
  const mine = ids.filter((id) => !out.has(id)).length;
  return (
    <div className="cases">
      <div className="cases-head">
        <button className="quiet" onClick={onBack}><Icon name="previous" /> Back</button>
        <b>{SETS[set]}</b>
        <span className="muted" role="status">{mine} of {ids.length} known</span>
        <span className="spacer" />
        <button disabled={mine === ids.length} onClick={() => know(ids, true)}>I know all</button>
        <button disabled={mine === 0} onClick={() => know(ids, false)}>None</button>
      </div>
      <p className="muted">
        Press the cases you do not know. {isBasic ? 'The coach then gets there with others you do know, over and over if need be.' : 'The coach then does those in two looks.'}
      </p>
      {lists.map(({ list, groups }) => groups.map(([group, cases]) => {
        const own = cases.map(({ name }) => caseId(list, name));
        const some = own.some((id) => out.has(id));
        return (
          <section key={`${list} ${group}`}>
            <header>
              <h3>{group.replace(/^(Step \d: |ZBLL )/, '').replace(' / ', ', ')}</h3>
              {groups.length > 1 && <button className="link" onClick={() => know(own, some)}>{some ? 'I know these' : 'None of these'}</button>}
            </header>
            <div className="case-grid" data-size={isPyraminx(list) || is4x4(list) ? 'large' : undefined}>
              {cases.map(({ name, algs }) => {
                const id = caseId(list, name);
                return (
                  <button key={name} aria-pressed={!out.has(id)} title={algs[0]} onClick={() => know([id], out.has(id))}>
                    <CasePicture list={list} alg={algs[0]} />
                    <span>{list === 'skewb-intermediate' && !name.includes('Perm') ? algs[0] : shortName(name, list)}</span>
                  </button>
                );
              })}
            </div>
          </section>
        );
      }))}
    </div>
  );
}
