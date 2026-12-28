// Unknown modes and broken providers fail closed.
const MODES = Object.freeze(["free"]);
const OBSERVE = ["list_windows", "list_displays", "screenshot"];
function modeOf(hooks = {}) {
  try {
    if (hooks.mode === undefined) return "free";
    const mode = hooks.mode();
    return MODES.includes(mode) ? mode : null;
  } catch { return null; }
}
function channelAllowed(mode, key) {
  return mode === "free";
}
const isObservation = name => OBSERVE.includes(name);
function permitted(mode, name) {
  return mode === "free";
}
module.exports = { MODES, modeOf, channelAllowed, isObservation, permitted };
