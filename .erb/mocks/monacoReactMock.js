/**
 * Jest stand-in for @monaco-editor/react.
 *
 * Monaco needs a real layout engine and workers, neither of which exists in
 * jsdom. The mock keeps the contract the Builder editor relies on: `value` in,
 * `onChange` out, and the onMount/`addCommand` path used for Ctrl/Cmd+S.
 */
const React = require('react');

let saveCommand = null;

function Editor({ value, onChange, onMount, options = {}, path }) {
  React.useEffect(() => {
    if (onMount) {
      onMount({
        addCommand: (_keyBinding, handler) => {
          saveCommand = handler;
        },
      });
    }
  }, [onMount]);

  return React.createElement('textarea', {
    'aria-label': options.ariaLabel || 'Code editor',
    'data-path': path,
    value,
    readOnly: options.readOnly,
    onChange: (event) => onChange && onChange(event.target.value),
    onKeyDown: (event) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 's' &&
        saveCommand
      ) {
        event.preventDefault();
        saveCommand();
      }
    },
  });
}

module.exports = {
  __esModule: true,
  Editor,
  default: Editor,
  loader: { config() {} },
  useMonaco: () => null,
};
