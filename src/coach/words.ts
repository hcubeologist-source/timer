import { opposite, type Stickers } from '../core/cube3';
import { pyraminxSides } from '../core/pyraminx';
import type { Plan, PlanStep } from './plan';
import { SETS, type CoachEvent } from './sets';

/* What the coach says about a solution, in plain words. */

export const COLOURS = ['white', 'red', 'green', 'yellow', 'orange', 'blue'];
const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
const NUMBERS = ['no', 'one', 'two', 'three', 'four'];

export function titleOf(step: PlanStep, plan: Pick<Plan, 'bottom'>): string {
  const bottom = COLOURS[plan.bottom];
  switch (step.id) {
    case 'cross':
      return `${capital(bottom)} ${step.name === 'Cross' ? 'cross' : 'x-cross'}`;
    case 'pair':
      return `${capital(step.colours!.map((face) => COLOURS[face]).join(' and '))} pair`;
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

/** A 2x2 has nothing that stays where it is, so nobody can say how it is held. */
export const hasSides = (event: CoachEvent) => event !== '222';
/** The colours of the sides around a puzzle in the hands, as faces. */
export function sidesOf(cube: Stickers, event: CoachEvent): { bottom: number; front: number; right: number } {
  if (event !== 'pyram') return { bottom: cube[31], front: cube[22], right: cube[13] };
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
  step.caseName?.replace(/^(Ortega OLL|PBL|CLL|EG-1|EG-2|LEG-1|TCLL[+-]) (\d+)( - )?/, (_, list, number, dash) => `${list} ${number}${dash ? ', ' : ''}`)
    .replace(/^OLL (\d+) - /, 'OLL $1, ');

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

function crossReason({ facts, moves }: PlanStep): string {
  const turns = moves.filter((move) => !'xyz'.includes(move[0])).length;
  const { shortest = turns, extra = 0 } = facts;
  const parts = [];
  if (turns <= shortest) parts.push(`${turns === 1 ? 'One turn' : `${turns} turns`}, the fewest there are.`);
  else parts.push(`${turns} turns. ${shortest} would do, but ${extra > 0 ? 'then no pair comes along' : 'they are harder to turn or leave worse pairs'}.`);
  if (extra > 0) parts.push(`Brings ${NUMBERS[extra]} ${extra === 1 ? 'pair' : 'pairs'} along.`);
  return parts.join(' ');
}

/** Something to go on for somebody who wants to find the step themselves. */
export const hintFor = (step: PlanStep, plan: Pick<Plan, 'bottom'>): string =>
  step.part === 0 ? `Starts with ${step.moves[0]}.` : reasonOf(step, plan);

/** Why this step, and what to look for. It gives nothing away about the moves. */
export function reasonOf(step: PlanStep, plan: Pick<Plan, 'bottom'>): string {
  const top = COLOURS[opposite(plan.bottom)];
  if (step.id === 'hold') {
    if (step.name === 'Turn the whole cube') return 'Everything from here on is turned with the cube held like this.';
    return `Everything from here on is turned holding it like this. The corner on top is the one without ${COLOURS[plan.bottom]}.`;
  }
  if (step.id === 'tips') return 'The tips turn by themselves. Each has to match the piece under it.';
  if (step.id === 'v') return startReason(step, COLOURS[plan.bottom]);
  if (step.id === 'edge') {
    const { edge, slot, stuck } = step.facts;
    if (stuck) return `It is in its place at the ${slot}, but the wrong way round. So it comes out and goes in again.`;
    return `It is ${edge!.where}${edge!.hidden ? ', out of sight' : ''}. Goes in at the ${slot}.`;
  }
  if (step.id === 'cross') return crossReason(step);
  if (step.id === 'pair') return pairReason(step);
  switch (step.name) {
    case 'Face':
      return `All of ${COLOURS[plan.bottom]} on one side. The colours round it need not match yet.`;
    case 'Layer':
      return `All of ${COLOURS[plan.bottom]} on one side, with the colours round it matching.`;
    case 'Layer but one':
      return 'Three corners right and the fourth in its place, but twisted.';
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
      return 'Only edges on top are left, and one algorithm puts all of them right.';
    case 'Line up':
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
/** A move for somebody who does not read the letters yet. */
export const describe = (move: string, event: CoachEvent = '333') =>
  event === 'pyram' ? PYRAMINX_SIDES[move.replace("'", '')][move.endsWith("'") ? 1 : 0] : move[1] === '2' ? `${HALF[move[0]]}, half a turn` : SIDES[move[0]][move[1] === "'" ? 1 : 0];

/** Letters as they are said aloud. */
export const spell = (moves: readonly string[], event: CoachEvent = '333') =>
  moves.map((move) => {
    if (event === 'pyram') {
      const letter = move.replace(/[^a-z]/gi, '');
      const isTip = 'ulrb'.includes(letter);
      return `${move[0] === '[' ? 'whole puzzle ' : ''}${letter.toUpperCase()}${isTip ? ' tip' : ''}${move.endsWith("'") ? ' prime' : ''}`;
    }
    const letter = move[0] === move[0].toUpperCase() ? move[0] : 'xyz'.includes(move[0]) ? move[0].toUpperCase() : `wide ${move[0].toUpperCase()}`;
    return letter + (move[1] === '2' ? ' 2' : move[1] === "'" ? ' prime' : '');
  }).join(', ');
