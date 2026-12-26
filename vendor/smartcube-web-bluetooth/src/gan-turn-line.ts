/**
 * Local addition, replacing the move buffers of the generation 3 and 4 drivers.
 *
 * Every turn has a number, going round from 255 to 0. A cube that is turned fast sends more than its
 * radio can carry and some turns get lost, but it remembers the latest ones and can be asked again.
 */
import type { GanCubeEvent, GanCubeEventMessage } from './gan-cube-protocol';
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

/** Passes turns and positions on in the order they were made, fetching what got lost in between. */
export class TurnLine {
    /** The number of the last turn passed on. Unknown until the cube first says where it is. */
    private last = -1;
    /** Turns that wait for an earlier one, by number. */
    private readonly held = new Map<number, Turn>();
    private report: Report | null = null;
    private asking: ReturnType<typeof setTimeout> | undefined;
    private tries = 0;
    private writing = false;

    constructor(private readonly wire: Wire) {}

    turn(turn: Turn): void {
        if (this.last === -1) return;
        if (!this.isNew(turn.serial)) return this.wire.emit(turn);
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

    position(report: Report): void {
        if (this.last === -1) this.last = report.serial;
        this.report = report;
        this.moveOn();
    }

    private ahead(serial: number): number {
        return (serial - this.last) & 0xff;
    }

    private isNew(serial: number): boolean {
        return this.ahead(serial) > 0 && this.ahead(serial) < 128;
    }

    /** The first stretch of missing turns, oldest first. */
    private missing(): number[] {
        const known = [...this.held.keys()].map((serial) => this.ahead(serial));
        const until = known.length ? Math.min(...known) - 1 : this.report ? this.ahead(this.report.serial) : 0;
        return Array.from({ length: until }, (_, i) => (this.last + 1 + i) & 0xff);
    }

    private moveOn(): void {
        const ready: GanCubeEvent[] = [];
        for (let next; (next = this.held.get((this.last + 1) & 0xff)); ) {
            this.last = next.serial;
            this.held.delete(next.serial);
            ready.push(next);
        }
        if (this.held.size === 0 && this.report) {
            const { serial } = this.report;
            if (!this.isNew(serial) || this.ahead(serial) <= READABLE) {
                ready.push(this.report);
                this.report = null;
                // At turn 255 some of these cubes say 0 with their position, so 0 is not to be relied on.
                if (this.isNew(serial) && serial !== 0) this.last = serial;
            }
        }
        if (this.held.size === 0 && !this.report) this.stopAsking();
        else if (this.asking === undefined) this.ask();
        ready.forEach((event) => this.wire.emit(event));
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
        const { report } = this;
        const ready: GanCubeEvent[] = [...this.held.values()].sort((a, b) => this.ahead(a.serial) - this.ahead(b.serial));
        const newest = Math.max(...[...this.held.keys(), ...(report ? [report.serial] : [])].map((serial) => this.ahead(serial)));
        this.last = (this.last + newest) & 0xff;
        this.held.clear();
        this.report = null;
        this.stopAsking();
        if (report) ready.push(report);
        else this.wire.askPosition().catch(() => {});
        ready.forEach((event) => this.wire.emit(event));
    }
}
