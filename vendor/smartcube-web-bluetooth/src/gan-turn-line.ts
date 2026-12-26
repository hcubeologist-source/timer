/**
 * Local addition, replacing the move buffers of the generation 3 and 4 drivers.
 *
 * Every turn has a number, going round from 255 to 0. A cube that is turned fast sends more than its
 * radio can carry and some turns get lost, but it remembers the latest ones and can be asked again.
 *
 * Positions should carry the number of the turn they follow, but some cubes write 0 with every one of
 * them. So a position with 0 is placed by comparing it with where the turns so far have led. If it does
 * not fit, it may only be late, so it counts once the cube repeats it without a turn in between.
 */
import type { GanCubeEvent, GanCubeEventMessage } from './gan-cube-protocol';
import { CubieCube } from './smartcube/cubie-cube';
import { keyOf, turned, turnsBetween } from './smartcube/turns-between';
import { trace } from './trace';

type Turn = GanCubeEvent & Extract<GanCubeEventMessage, { type: 'MOVE' }>;
type Report = GanCubeEvent & Extract<GanCubeEventMessage, { type: 'FACELETS' }>;

interface Wire {
    /** Asks for `count` turns, counting back from turn number `serial`. */
    askHistory(serial: number, count: number): Promise<void>;
    askPosition(): Promise<void>;
    emit(event: GanCubeEvent): void;
}

/** A question or its answer can get lost as well, so it is repeated. */
const ANSWER_WITHIN_MS = 150;
const TRIES = 5;
/** What fits in one answer of either generation. */
const MOST_AT_ONCE = 24;
/** A position this many turns ahead says well enough which turns were made. */
const READABLE = 3;
/** With more turns lost than can be read from a position, the next turn tells which to ask for. Unless none comes. */
const STILL_AFTER_MS = 600;
const SOLVED = keyOf(new CubieCube());

/**
 * Passes turns and positions on in the order they were made, fetching what got lost in between. It gives
 * them numbers of its own, which can be relied on: a position has the number of the turn it follows.
 */
export class TurnLine {
    private started = false;
    /** The cube's number for the last turn passed on. Null until a turn tells. */
    private last: number | null = null;
    /** This many of the latest turns were read from a position without a number, so there may have been more. */
    private guessed = 0;
    /** Where the turns passed on have led. Null after some went missing for good. */
    private place: CubieCube | null = null;
    /** A position without a number that did not fit, until the next turn. */
    private doubted: { key: string; since: number } | null = null;
    /** Our own number for the last turn passed on. */
    private passed = 0;
    /** Turns that wait for an earlier one, by number. */
    private readonly held = new Map<number, Turn>();
    /** A position that waits for the turn before it, `after`. */
    private report: { event: Report; after: number | null; isNumbered: boolean } | null = null;
    private asking: ReturnType<typeof setTimeout> | undefined;
    private tries = 0;
    private writing = false;

    constructor(private readonly wire: Wire) {}

    turn(turn: Turn): void {
        if (!this.started) return; // the first position will include it
        this.doubted = null;
        if (this.last === null) this.last = (turn.serial - 1) & 0xff;
        if (!this.isNew(turn.serial)) {
            const behind = (this.last - turn.serial) & 0xff;
            // Only a turn passed on for real is late. One that clashes with a guess proves the guess wrong.
            if (behind >= this.guessed) return this.wire.emit({ ...turn, serial: (this.passed - behind) & 0xff });
            this.last = (turn.serial - 1) & 0xff;
        }
        this.held.set(turn.serial, turn);
        this.moveOn();
    }

    history(turns: Turn[]): void {
        const missing = new Set(this.missing());
        const found = turns.filter((turn) => missing.has(turn.serial));
        found.forEach((turn) => this.held.set(turn.serial, turn));
        if (found.length === 0) return;
        this.stopAsking();
        this.moveOn();
    }

    position(event: Report): void {
        const isNumbered = event.serial !== 0;
        if (!this.started) {
            this.started = true;
            if (isNumbered) this.last = event.serial;
        }
        // Messages arrive in order, so without a number it follows at least the newest turn heard so far.
        this.report = { event, after: isNumbered ? event.serial : this.newest(), isNumbered };
        this.moveOn();
    }

    /** The cube says that it is solved now. */
    solved(): void {
        if (this.place && keyOf(this.place) === SOLVED) return;
        this.wire.askPosition().catch(() => {});
    }

    private ahead(serial: number): number {
        return this.last === null ? 0 : (serial - this.last) & 0xff;
    }

    private isNew(serial: number): boolean {
        return this.ahead(serial) > 0 && this.ahead(serial) < 128;
    }

    private newest(): number | null {
        return [...this.held.keys()].reduce<number | null>(
            (newest, serial) => (this.ahead(serial) > this.ahead(newest!) ? serial : newest), this.last);
    }

    /** The first stretch of missing turns, oldest first. */
    private missing(): number[] {
        if (this.last === null) return [];
        const known = [...this.held.keys()].map((serial) => this.ahead(serial));
        const until = known.length ? Math.min(...known) - 1 : this.report?.after ? this.ahead(this.report.after) : 0;
        return Array.from({ length: until }, (_, i) => (this.last! + 1 + i) & 0xff);
    }

    private moveOn(): void {
        const ready: GanCubeEvent[] = [];
        for (;;) {
            const next = this.last === null ? undefined : this.held.get((this.last + 1) & 0xff);
            if (this.isReportDue()) ready.push(...this.passReport());
            else if (next) ready.push(this.pass(next));
            else break;
        }
        if (this.held.size === 0 && !this.report) this.stopAsking();
        else if (this.asking === undefined) this.ask();
        ready.forEach((event) => this.wire.emit(event));
    }

    private isReportDue(): boolean {
        if (!this.report) return false;
        const { after, isNumbered } = this.report;
        if (after === null || !this.isNew(after)) return true;
        return isNumbered && this.held.size === 0 && this.ahead(after) <= READABLE;
    }

    private pass(turn: Turn): Turn {
        this.held.delete(turn.serial);
        this.last = turn.serial;
        this.guessed = 0;
        this.passed++;
        this.place &&= turned(this.place, turn.face, turn.direction === 0 ? 1 : 3);
        return { ...turn, serial: this.passed & 0xff };
    }

    private passReport(): Report[] {
        const { event, after, isNumbered } = this.report!;
        this.report = null;
        const { CP, CO, EP, EO } = event.state;
        const hasEdges = EP.length > 0; // not on a 2x2
        const cube = new CubieCube().init(
            CP.map((piece, i) => piece | (CO[i]! << 3)), hasEdges ? EP.map((piece, i) => (piece << 1) | EO[i]!) : new CubieCube().ea);
        if (isNumbered) {
            const more = this.ahead(after!);
            if (more >= 128) return []; // out of date
            this.last = after;
            this.guessed = 0;
            this.passed += more;
        } else if (this.place && hasEdges && keyOf(cube) !== keyOf(this.place)) {
            if (this.doubted?.key !== keyOf(cube)) {
                this.doubted = { key: keyOf(cube), since: event.timestamp };
                this.wire.askPosition().catch(() => {});
                return [];
            }
            const lost = turnsBetween(this.place, cube)?.length;
            if (lost === undefined) {
                if (event.timestamp - this.doubted.since < STILL_AFTER_MS) return [];
                // Too many to tell. The next turn says what number the cube is at.
                this.last = null;
                this.guessed = 0;
            } else {
                if (this.last !== null) this.last = (this.last + lost) & 0xff;
                this.guessed += lost;
                this.passed += lost;
            }
        }
        this.place = cube;
        this.doubted = null;
        return [{ ...event, serial: this.passed & 0xff }];
    }

    private stopAsking(): void {
        clearTimeout(this.asking);
        this.asking = undefined;
        this.tries = 0;
    }

    private ask(): void {
        const missing = this.missing();
        if (this.tries === TRIES || missing.length > MOST_AT_ONCE) return this.giveUp();
        this.tries++;
        this.asking = setTimeout(() => this.ask(), ANSWER_WITHIN_MS);
        if (this.writing) return;
        // Answers hold two turns to a byte and always start with an odd number.
        const serial = missing.at(-1)! | 1;
        const count = ((serial - missing[0]!) & 0xff) + 1;
        // A firmware fault makes up turns before number 0, so those are asked for separately, afterwards.
        const safe = Math.min(count + (count % 2), serial + 1);
        this.writing = true;
        this.wire.askHistory(serial, safe).catch(() => {}).then(() => { this.writing = false; });
    }

    /** The missing turns are not coming. Goes on without them: the position will put things right. */
    private giveUp(): void {
        trace('turns went missing, asking for the position');
        this.stopAsking();
        this.place = null;
        const ready: GanCubeEvent[] = [];
        if (!this.report) this.wire.askPosition().catch(() => {});
        const turns = [...this.held.values()].sort((a, b) => this.ahead(a.serial) - this.ahead(b.serial));
        const until = this.report?.after ?? null;
        for (const turn of turns) {
            if (this.report && until !== null && this.ahead(turn.serial) > this.ahead(until)) ready.push(...this.passAsItIs());
            ready.push(this.pass(turn));
        }
        if (this.report) ready.push(...this.passAsItIs());
        ready.forEach((event) => this.wire.emit(event));
    }

    /** Passes the position on as the truth, whatever was missing before it. */
    private passAsItIs(): Report[] {
        const { after } = this.report!;
        this.last = after;
        return this.passReport();
    }
}
