/** Jest stand-in for monaco-editor: only the keybinding surface is exercised. */
module.exports = {
  KeyMod: { CtrlCmd: 1 },
  KeyCode: { KeyS: 83 },
  editor: {},
};
