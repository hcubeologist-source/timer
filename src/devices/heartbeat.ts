/** How many of the latest gaps between reports to judge the beat by, and how many it takes. */
const GAPS_KEPT = 8;
const GAPS_NEEDED = 5;
/** Reports this close together were held back and delivered at once, so they say nothing about the beat. */
const HELD_BACK_MS = 200;
/** How far a gap may be from the usual one and still belong to the beat. */
const UNEVEN = 0.15;
/** How much too early a report has to be, as a part of the beat, before it is one too many. */
const TOO_EARLY = 0.2;
/** A press can be reported more than once. */
const SAME_PRESS_MS = 700;
/** Without a beat, a report counts as a press only once the device has been silent this long. */
const QUIET_MS = 10_000;
const QUIET_SAME_PRESS_MS = 3000;

/**
 * Finds presses of the reset button among the "idle" reports of a QiYi timer or adapter.
 *
 * Some of these send "idle" by themselves, a little over once a second, and a press looks exactly the
 * same. What gives a press away is that it is one report more than the steady beat has room for. Bluetooth
 * can hold reports back and then deliver several at once, so a report is only one too many if it is early
 * even after allowing for how late the ones before it were.
 *
 * A device without a beat reports "idle" only when reset is pressed, once it has proved that by staying
 * silent for a while.
 */
export class Heartbeat {
  private beat: number | null = null;
  private gaps: number[] = [];
  /** The latest report of any kind, and the latest that belonged to the beat. */
  private heardAt: number | null = null;
  private beatAt: number | null = null;
  /** How far behind the beat is running. Reports may come early by this much to catch up. */
  private behind = 0;
  /** Reports in a row that were on the beat. */
  private onBeat = 0;
  private settled = false;
  private pressedAt = -Infinity;
  private silentDevice = false;

  /** The timer is doing something other than waiting. The beat is remembered, but not where it was. */
  interrupt() {
    this.heardAt = this.beatAt = null;
    this.behind = this.onBeat = 0;
    this.settled = false;
  }

  /** Takes in an "idle" report and says whether it was a press. */
  isPress(time: number): boolean {
    const sinceHeard = this.heardAt === null ? null : time - this.heardAt;
    this.heardAt = time;
    if (sinceHeard !== null) this.learn(sinceHeard);

    const { beat } = this;
    if (beat === null) {
      if (sinceHeard === null) return false;
      if (sinceHeard >= QUIET_MS) this.silentDevice = true;
      return this.silentDevice && sinceHeard >= QUIET_SAME_PRESS_MS;
    }
    if (this.beatAt === null) {
      this.beatAt = time;
      return false;
    }

    const late = time - this.beatAt - beat;
    if (this.settled && late + this.behind < -TOO_EARLY * beat) {
      const samePress = time - this.pressedAt < SAME_PRESS_MS;
      this.pressedAt = time;
      return !samePress;
    }
    this.beatAt = time;
    this.behind = Math.max(0, this.behind + late);
    this.onBeat = Math.abs(late) <= UNEVEN * beat ? this.onBeat + 1 : 0;
    // Twice on the beat, and that is simply where the beat is now.
    if (this.onBeat >= 2) {
      this.settled = true;
      this.behind = 0;
    }
    return false;
  }

  private learn(gap: number) {
    if (gap < HELD_BACK_MS) return;
    this.gaps = [...this.gaps, gap].slice(-GAPS_KEPT);
    if (this.gaps.length < GAPS_NEEDED) return;
    const usual = [...this.gaps].sort((a, b) => a - b)[this.gaps.length >> 1];
    const even = this.gaps.filter((g) => Math.abs(g - usual) <= UNEVEN * usual);
    if (even.length >= 0.75 * this.gaps.length) this.beat = even.reduce((a, b) => a + b) / even.length;
    else if (even.length < 0.5 * this.gaps.length) this.beat = null;
  }
}
