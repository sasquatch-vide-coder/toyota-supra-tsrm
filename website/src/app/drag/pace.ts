const SLOW = 21.5; // ms a picture may take
const SPAN = 70; // pictures to a measurement

/** Decides from how fast pictures come how much to ask of the graphics card: level 0 is everything, `last` the least. */
export function makePace(last: number) {
  const gaps: number[] = [];
  let level = 0,
    least = 0, // a level above this one has proved too much
    seen = 0,
    before = 0,
    futile = 0,
    capped = false,
    trying = false;
  return {
    get level() {
      return level;
    },
    /** Takes note of a picture, and tells whether the level has changed. At rest pictures are few on purpose. */
    note(time: number, resting: boolean) {
      const gap = seen ? time - seen : 0;
      seen = resting ? 0 : time;
      if (resting || capped || gap <= 0) return false;
      if (gap > 250) gaps.length = 0; // away for a while, or loading
      else gaps.push(gap);
      if (gaps.length < SPAN) return false;
      // The first few after a change are no measure, nor are single hitches.
      const typical = gaps.splice(0).slice(20).sort((a, b) => a - b)[25];
      if (typical < SLOW) before = 0;
      if (typical < SLOW || level === last) return false;
      // Where less work brings no more pictures, something else holds them up.
      futile = before && typical > before * 0.94 ? futile + 1 : 0;
      before = typical;
      capped = futile > 1;
      if (trying) least = level + 1;
      level = capped ? 0 : level + 1;
      return true;
    },
    /** Between runs, goes back up a level in case it was only a passing hiccup. */
    retry() {
      if (level <= least) return false;
      level--;
      trying = true;
      before = futile = gaps.length = 0;
      return true;
    },
  };
}
