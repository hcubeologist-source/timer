import { opposite, type Stickers } from '../core/cube3';
import { pyraminxSides } from '../core/pyraminx';
import type { Plan, PlanStep } from './plan';
import type { Round } from './reduce';
import { isRotation } from './cube';
import { SETS, type CoachEvent } from './sets';

/* What the coach says about a solution, in plain words. */

export const COLOURS = ['white', 'red', 'green', 'yellow', 'orange', 'blue'];
const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
const named = (faces: readonly number[]) => faces.map((face) => COLOURS[face]).join(' and ');

export function titleOf(step: PlanStep, plan: Pick<Plan, 'bottom'>): string {
  const bottom = COLOURS[plan.bottom];
  switch (step.id) {
    case 'cross':
      return `${capital(bottom)} ${step.name === 'Cross' ? 'cross' : 'x-cross'}`;
    case 'pair':
      return `${capital(step.colours!.map((face) => COLOURS[face]).join(' and '))} pair`;
    case 'centre':
      return `${capital(named(step.pieces!.flat()))} ${step.pieces!.length > 1 ? 'centres' : 'centre'}`;
    case 'cross-edge':
      return `${capital(named(step.pieces![0]))} edge`;
    case 'edges': {
      const edges = step.pieces!;
      const { round, before, isLast } = step.facts;
      if (round) return `${isLast ? 'Last' : before === 0 ? 'First' : 'Next'} ${NUMBERS[edges.length]} edges`;
      return edges.length === 1 ? `${capital(named(edges[0]))} edge` : edges.length === 0 ? 'Centres back' : `${capital(NUMBERS[edges.length])} edges`;
    }
    case 'edge':
      return `${capital(step.colours!.map((face) => COLOURS[face]).join(' and '))} edge`;
    case 'v':
      return `${capital(bottom)} ${step.name === 'V' ? 'V' : 'layer'}`;
    case 'face':
    case 'layer':
      return step.name === 'Layer but one' ? `${capital(bottom)} layer, one corner twisted` : `${capital(bottom)} ${step.name.toLowerCase()}`;
    default:
      return step.name;
  }
}

/** The colours of the sides around a puzzle in the hands, as faces. */
export function sidesOf(cube: Stickers, event: CoachEvent): { bottom: number; front: number; right: number; top?: number } {
  // On a Skewb the centres change places, so it goes by the ones that are there now.
  if (event === 'skewb') return { bottom: cube[15], front: cube[10], right: cube[5], top: cube[0] };
  if (event !== 'pyram') return { bottom: cube[31], front: cube[22], right: cube[13], top: opposite(cube[31]) };
  const [bottom, right, , front] = pyraminxSides(cube);
  return { bottom, front, right };
}
/** How a puzzle is held. */
export function holdOf(cube: Stickers, event: CoachEvent = '333') {
  const { bottom, front } = sidesOf(cube, event);
  return `${capital(COLOURS[bottom])} underneath, ${COLOURS[front]} in front`;
}

/** The case as people know it, without the name of the list it is in. */
export const caseNameOf = (step: PlanStep) =>
  step.set?.startsWith('4x4') ? parityName(step.caseName!) : step.caseName?.replace(/^(Ortega OLL|PBL|CLL|EG-1|EG-2|LEG-1|TCLL[+-]) (\d+)( - )?/, (_, list, number, dash) => `${list} ${number}${dash ? ', ' : ''}`)
    .replace(/^OLL (\d+) - /, 'OLL $1, ');

/** A PLL with parity by the letters people know it by. */
export const parityName = (name: string) => name.replace(/( Parity)? - .*$/, '');

function pairReason({ facts, moves, set }: PlanStep): string {
  const { corner, edge, slot, stuck, skips, keyhole } = facts;
  const place = (what: string, spot = corner) => `${what} ${spot!.where}${spot!.hidden ? ', out of sight' : ''}`;
  if (keyhole) {
    const isEdge = keyhole.home === 'corner';
    const spin = moves[0][0] === 'y' ? 'Turn the whole cube first. ' : '';
    const how = isEdge
      ? `The bottom turns to bring the open slot at the ${keyhole.through} under the ${slot}, where the edge goes in.`
      : `The bottom turns to bring its place under the open slot at the ${keyhole.through}, where the corner goes in.`;
    return `The ${keyhole.home} is home already. ${isEdge ? place('Edge', edge) : place('Corner')}. ${spin}${how} ${moves.at(-1)![0] === 'D' ? 'Then the bottom turns back.' : 'The bottom stays like that for the next pair.'}`;
  }
  const parts = [`${place('Corner')}. ${place('Edge', edge)}.`];
  if (stuck) parts.push('One of them is stuck in another slot, which is opened first.');
  const turnsBack = moves.some((move) => /^[Bb]/.test(move));
  if (moves[0][0] === 'y') parts.push(`Turn the whole cube first, then it goes in at the ${slot}${turnsBack ? '' : ' without turning the back'}.`);
  else parts.push(`Goes in at the ${slot}.`);
  if (set && set in SETS) parts.push(skips ? `${SETS[set]} makes the top flat at the same time.` : `${SETS[set]} gets the edges on top right at the same time.`);
  return parts.join(' ');
}

function startReason({ facts, name, moves }: PlanStep, bottom: string): string {
  const { shortest = 0, edges = [] } = facts;
  const others = edges.map(([, face]) => COLOURS[face]);
  const what = name === 'V'
    ? `All of ${bottom} underneath but one edge. The edges that go in are ${bottom} with ${others.join(' and ')}.`
    : `All of ${bottom} underneath, and nothing left to do there.`;
  const turns = moves.length === 1 ? 'One turn' : `${moves.length} turns`;
  return `${what} ${moves.length <= shortest ? `${turns}, the fewest there are.` : `${turns}. ${shortest} would do, but leave more to do afterwards.`}`;
}

/** The first three edges, where the upper half that is seen on one side goes over to the other when the slice turns back. */
function lineReason(moves: readonly string[], edges: number, isMoved: boolean): string {
  const [seen, goes, turn] = moves.find((move) => move[0] !== 'z' && move.includes('w') && !/^3/.test(move)) === "Uw'" ? ['right', 'left', "y'"] : ['left', 'right', 'y'];
  const done = edges > 3 ? `All ${NUMBERS[edges]} are done` : edges === 3 ? 'All three join in the middle' : `With the ${edges === 2 ? 'one' : 'two'} in the middle that ${edges === 2 ? 'is' : 'are'} done already, all three are there`;
  return `${isMoved ? 'One edge is moved out of the way, and then comes the slice.' : 'The slice comes first.'} Look at the upper half in front on the ${seen}, and put its other half in at the lower ${goes}. Turn the cube with ${turn} and repeat. ${done} when the slice turns back.`;
}

/** How a round of pairing goes: one slice and back again. */
function roundReason(round: Round, edges: number, moves: readonly string[], isMoved: boolean, isLast = false, isFirst = false): string {
  const end = isLast ? ' From here on it is solved like a 3x3.' : '';
  switch (round) {
    case 'line':
      return lineReason(moves, edges, isMoved) + end;
    case 'flip':
      return `Two edges share their halves crosswise. The slice, one place turned over, and both join when it turns back.${end}`;
    case 'cycle':
      return `${isFirst ? 'Two pieces with the same colours make one edge. ' : ''}The slice joins one edge. It is swapped for one that is not done, and the ${edges === 2 ? 'other joins' : edges === 3 ? `${isLast ? 'last' : 'other'} two join` : 'rest join'} when it turns back.${end}`;
  }
}

/** The steps that make a 3x3 of a 4x4. */
function bigReason({ id, name, facts, pieces, moves }: PlanStep, plan: Pick<Plan, 'bottom'>): string {
  const { before = 0, isLast, isTurned, round, method } = facts;
  const isRedux = method === 'redux';
  const cross = COLOURS[plan.bottom];
  if (id === 'centre' && name === 'Centre') {
    return before === 0
      ? 'The four pieces in the middle of a side belong together. On a 4x4 they can move, so they come first.'
      : `It goes opposite ${COLOURS[opposite(pieces![0][0])]}, which stays whole.`;
  }
  if (id === 'centre') {
    if (pieces!.length > 1) return 'When one of the last two comes right, so does the other.';
    if (isRedux) {
      return before === 0
        ? 'The other four go round the cube. Only the top and the layers on the right turn, so the first two stay whole on the sides.'
        : 'It goes beside the last one, in the order the colours have round the cube. What is done comes apart and comes back.';
    }
    return before === 0
      ? `It goes where it matches the edge of the cross beside it. Only the top and the layers on the right turn, so the ${cross} cross stays on the left.`
      : 'It goes beside the last one, in the order the colours have round the cube. What is done comes apart and comes back.';
  }
  if (id === 'cross-edge') {
    if (before === 0) return `Two pieces with the same colours make one edge. It goes beside the ${cross} centre, which is on the left now.`;
    return isLast ? `The last edge of the ${cross} cross goes into the gap. The centres are whole again at the end.` : `It goes beside the ${cross} centre too, in the order the centres have round the cube.`;
  }
  if (pieces!.length === 0 && !round) return 'The layers turn back until every centre is whole.';
  const starts = before > 0 ? '' : isRedux ? `Now ${cross} goes underneath. ` : `Now the ${cross} cross goes underneath. `;
  const storing = isRedux && before === 0 ? 'Finished edges wait on top and underneath, where the slice does not reach them. ' : '';
  if (round) return starts + storing + roundReason(round, pieces!.length, moves, facts.acts?.[0]?.kind === 'bring', isLast, isRedux && before === 0);
  if (isTurned) return `${starts}Two halves of an edge meet in the middle and are taken out to the top. The centres can wait.`;
  if (isLast) return `${starts}The last halves meet, and the centres are whole again. From here on it is solved like a 3x3.`;
  return `${starts}Halves of an edge meet in the middle and are taken out to the top, and the centres are whole again.`;
}

function crossReason({ facts, moves }: PlanStep): string {
  const turns = moves.filter((move) => !'xyz'.includes(move[0])).length;
  const { shortest = turns, extra = 0 } = facts;
  const parts = [];
  if (turns <= shortest) parts.push(`${turns === 1 ? 'One turn' : `${turns} turns`}, the fewest there are.`);
  else parts.push(`${turns} turns. ${shortest} would do, but ${extra > 0 ? 'then no pair comes along' : 'they are harder to turn or leave worse pairs'}.`);
  if (extra > 0) parts.push(`Brings ${NUMBERS[extra]} ${extra === 1 ? 'pair' : 'pairs'} along.`);
  return parts.join(' ');
}

/** An algorithm of a Skewb by the letters of its hammers. */
const hammersIn = (hammers?: string) => {
  if (!hammers) return '';
  const own = [...(hammers.includes('S') ? ["S is the sledgehammer, R' F R F'"] : []), ...(hammers.includes('H') ? ["H is the hedgeslammer, F R' F' R"] : [])];
  return ` In short ${hammers}. ${own.join(', and ')}.`;
};

/** Something to go on for somebody who wants to find the step themselves. */
export const hintFor = (step: PlanStep, plan: Pick<Plan, 'bottom'>): string =>
  step.part === 0 ? `Starts with ${step.moves.find((move) => !isRotation(move)) ?? step.moves[0]}.` : reasonOf(step, plan);

/** Why this step, and what to look for. It gives nothing away about the moves. */
export function reasonOf(step: PlanStep, plan: Pick<Plan, 'bottom'>): string {
  const top = COLOURS[opposite(plan.bottom)];
  if (step.id === 'hold') {
    if (step.name === 'Turn the whole Skewb') return 'Everything from here on is turned holding it like this. The colours are those of the centres. Capital letters turn about the corners on top, small ones about those underneath.';
    if (step.name === 'Turn the whole cube') return 'Everything from here on is turned with the cube held like this.';
    return `Everything from here on is turned holding it like this. The corner on top is the one without ${COLOURS[plan.bottom]}.`;
  }
  if (step.id === 'tips') return 'The tips turn by themselves. Each has to match the piece under it.';
  if (step.id === 'v') return startReason(step, COLOURS[plan.bottom]);
  if (step.id === 'edge') {
    const { edge, slot, stuck } = step.facts;
    if (slot === 'back') {
      const goal = 'Once it is home at the back, only the three edges round the front are left.';
      if (stuck) return `It is in its place at the back, but the wrong way round. So it comes out and goes in again. ${goal}`;
      return edge!.where === 'at the back' ? `It is at the back, but the top does not match it. ${goal}` : `It is ${edge!.where}${edge!.hidden ? ', out of sight' : ''}. ${goal}`;
    }
    if (stuck) return `It is in its place at the ${slot}, but the wrong way round. So it comes out and goes in again.`;
    return `It is ${edge!.where}${edge!.hidden ? ', out of sight' : ''}. Goes in at the ${slot}.`;
  }
  if (step.id === 'centre' || step.id === 'cross-edge' || step.id === 'edges') return bigReason(step, plan);
  if (step.id === 'cross') return crossReason(step);
  if (step.id === 'pair') return pairReason(step);
  if (step.set === 'skewb-intermediate') {
    const { hammers } = step.facts;
    return `${step.id === 'oll' ? `Makes the whole top ${top}. The centres round the side can wait.` : 'Only the four centres round the side are left.'}${hammersIn(hammers)}`;
  }
  if (step.name === 'Top and centres') return `One algorithm for the top and the centres round the side.${hammersIn(step.facts.hammers)}`;
  if (step.id === 'layer' && step.facts.shortest) {
    const { length } = step.moves;
    return `All of ${COLOURS[plan.bottom]} on one side, with the colours round it matching. ${length <= step.facts.shortest ? `${length === 1 ? 'One turn' : `${length} turns`}, the fewest there are.` : `${length} turns. ${step.facts.shortest} would do, but are harder to turn or leave more to do.`}`;
  }
  switch (step.name) {
    case 'Face':
      return `All of ${COLOURS[plan.bottom]} on one side. The colours round it need not match yet.`;
    case 'Layer':
      return `All of ${COLOURS[plan.bottom]} on one side, with the colours round it matching.`;
    case 'Layer but one':
      return 'Three corners right and the fourth in its place, but twisted.';
    case 'OLL parity':
      return 'An odd number of edges on top is the wrong way up. A 3x3 never has that, so it is put right before OLL.';
    case 'OLL with parity':
      return `An odd number of edges on top is the wrong way up, which a 3x3 never has. This puts that right and makes the whole top ${top} at once.`;
    case 'PLL parity':
      return 'Two edges have changed places, which a 3x3 never has. This swaps two of them, and what is left then is an ordinary PLL.';
    case 'PLL with parity':
      return 'Two edges have changed places, which a 3x3 never has. This puts that and the rest of PLL right at once.';
    case 'OLL edges':
      return `First look: a ${top} cross on top.`;
    case 'OLL corners':
      return `Second look: the rest of the top ${top}.`;
    case 'OLL':
      return `Makes the whole top ${top}.`;
    case 'COLL':
      return 'The edges on top are right already, so this turns and places the corners at once.';
    case 'ZBLL':
      return 'The edges on top are right already, so this one algorithm solves all that is left.';
    case 'PLL corners':
      return 'First look: the corners go to their places.';
    case 'PLL edges':
      return 'Second look: the edges go to their places.';
    case 'PLL':
      return 'Everything on top goes to its place.';
    case 'PBL':
      return 'The corners of both layers go to their places.';
    case 'Last four edges':
      return 'The edge still missing underneath and the three on top, all at once.';
    case 'Last three edges':
      if (step.set === 'pyraminx-l3e') return 'The V and the edge at the back are done. The three edges round the front go in together.';
      return 'Only edges on top are left, and one algorithm puts all of them right.';
    case 'AUF':
      return 'Turn the top until the sides match.';
    default:
      return 'Solves all that is left at once.';
  }
}

const SIDES: Record<string, [string, string]> = {
  R: ['Right side up', 'Right side down'],
  L: ['Left side down', 'Left side up'],
  U: ['Top to the left', 'Top to the right'],
  D: ['Bottom to the right', 'Bottom to the left'],
  F: ['Front clockwise', 'Front anticlockwise'],
  B: ['Back anticlockwise, as you see it', 'Back clockwise, as you see it'],
  M: ['Middle down', 'Middle up'],
  E: ['Middle layer to the right', 'Middle layer to the left'],
  S: ['Middle clockwise, like the front', 'Middle anticlockwise, like the front'],
  r: ['Two layers on the right up', 'Two layers on the right down'],
  l: ['Two layers on the left down', 'Two layers on the left up'],
  u: ['Two layers on top to the left', 'Two layers on top to the right'],
  d: ['Two layers below to the right', 'Two layers below to the left'],
  f: ['Two layers in front clockwise', 'Two layers in front anticlockwise'],
  b: ['Two layers at the back anticlockwise', 'Two layers at the back clockwise'],
  x: ['Tip the whole cube back', 'Tip the whole cube towards you'],
  y: ['Turn the whole cube to the left', 'Turn the whole cube to the right'],
  z: ['Roll the whole cube to the right', 'Roll the whole cube to the left'],
};
const HALF: Record<string, string> = {
  R: 'Right side', L: 'Left side', U: 'Top', D: 'Bottom', F: 'Front', B: 'Back', M: 'Middle', E: 'Middle layer', S: 'Middle, like the front',
  r: 'Two layers on the right', l: 'Two layers on the left', u: 'Two layers on top', d: 'Two layers below', f: 'Two layers in front', b: 'Two layers at the back',
  x: 'Whole cube over', y: 'Whole cube round', z: 'Whole cube over, sideways',
};
const PYRAMINX_SIDES: Record<string, [string, string]> = {
  U: ['Top to the left', 'Top to the right'],
  R: ['Right corner up', 'Right corner down'],
  L: ['Left corner down', 'Left corner up'],
  B: ['Back corner anticlockwise, as you see it', 'Back corner clockwise, as you see it'],
  u: ['Top tip to the left', 'Top tip to the right'],
  r: ['Right tip up', 'Right tip down'],
  l: ['Left tip down', 'Left tip up'],
  b: ['Back tip anticlockwise, as you see it', 'Back tip clockwise, as you see it'],
  y: ['Turn the whole puzzle to the left', 'Turn the whole puzzle to the right'],
  '[R]': ['Turn everything about the right corner, the front goes up', 'Turn everything about the right corner, the front goes down'],
  '[L]': ['Turn everything about the left corner, the front goes down', 'Turn everything about the left corner, the front goes up'],
  '[B]': ['Roll the whole puzzle to the left', 'Roll the whole puzzle to the right'],
};
const SKEWB_CORNER: Record<string, string> = { F: 'Front right', R: 'Back right', B: 'Back left', L: 'Front left' };
const describeSkewb = (move: string) =>
  isRotation(move) ? (move[1] === '2' ? `${HALF[move[0]]}, half a turn` : SIDES[move[0]][move[1] === "'" ? 1 : 0]).replace('cube', 'puzzle')
    : `${SKEWB_CORNER[move[0].toUpperCase()]} corner ${move[0] === move[0].toUpperCase() ? 'on top' : 'underneath'}, ${move[1] === "'" ? 'anticlockwise' : 'clockwise'}`;
/** On a 4x4, the layer that turns alone when there is a number before the letter. */
const BESIDE: Record<string, string> = {
  R: 'Only the layer beside the right side', L: 'Only the layer beside the left side', U: 'Only the layer under the top',
  D: 'Only the layer above the bottom', F: 'Only the layer behind the front', B: 'Only the layer before the back',
};
const partsOf = (move: string) => /^(\d?)([a-z])(w?)(.*)$/i.exec(move)!.slice(1);
function describeBig(move: string): string {
  const [count, letter, wide, way] = partsOf(move);
  const key = wide ? letter.toLowerCase() : letter;
  const text = way === '2' ? `${HALF[key]}, half a turn` : SIDES[key][way === "'" ? 1 : 0];
  if (count && !wide) return text.replace(HALF[letter], BESIDE[letter]);
  return text.replace('Two', count === '3' ? 'Three' : 'Two').replace(/^Middle( layer)?/, 'Both middle layers');
}

/** A move for somebody who does not read the letters yet. */
export const describe = (move: string, event: CoachEvent = '333') =>
  event === 'skewb' ? describeSkewb(move) : event === '444' ? describeBig(move) : event === 'pyram' ? PYRAMINX_SIDES[move.replace("'", '')][move.endsWith("'") ? 1 : 0] : move[1] === '2' ? `${HALF[move[0]]}, half a turn` : SIDES[move[0]][move[1] === "'" ? 1 : 0];

/** Letters as they are said aloud. */
export const spell = (moves: readonly string[], event: CoachEvent = '333') =>
  moves.map((move) => {
    if (event === 'pyram') {
      const letter = move.replace(/[^a-z]/gi, '');
      const isTip = 'ulrb'.includes(letter);
      return `${move[0] === '[' ? 'whole puzzle ' : ''}${letter.toUpperCase()}${isTip ? ' tip' : ''}${move.endsWith("'") ? ' prime' : ''}`;
    }
    if (event === 'skewb') return `${isRotation(move) ? 'whole puzzle ' : move[0] === move[0].toUpperCase() ? '' : 'lower '}${move[0].toUpperCase()}${move[1] === '2' ? ' 2' : move[1] ? ' prime' : ''}`;
    if (event === '444') {
      const [count, letter, wide, way] = partsOf(move);
      return `${wide ? (count === '3' ? 'triple wide ' : 'wide ') : count ? 'inner ' : ''}${letter.toUpperCase()}${way === '2' ? ' 2' : way ? ' prime' : ''}`;
    }
    const letter = move[0] === move[0].toUpperCase() ? move[0] : 'xyz'.includes(move[0]) ? move[0].toUpperCase() : `wide ${move[0].toUpperCase()}`;
    return letter + (move[1] === '2' ? ' 2' : move[1] === "'" ? ' prime' : '');
  }).join(', ');
