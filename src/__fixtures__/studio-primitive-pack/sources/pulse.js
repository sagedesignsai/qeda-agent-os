// Sample Pulse: one accent disc breathes on a 1.25 s cycle, with a label below.
var api = null;

window.setup = function (nextApi) {
  api = nextApi;
};

window.seek = function (t) {
  if (!api) return;
  var ctx = api.ctx;
  var width = api.width;
  var height = api.height;
  var accent = api.vars.accent || '#f59e0b';
  var label = String(api.vars.label || 'Sample');
  var size = Math.min(width, height);
  var phase = (t % 1.25) / 1.25;
  var breath = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);

  ctx.clearRect(0, 0, width, height);
  ctx.globalAlpha = 0.35 + 0.65 * breath;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(width / 2, height / 2, size * (0.1 + 0.04 * breath), 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#ffffff';
  ctx.font = '600 ' + Math.round(size * 0.06) + 'px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, width / 2, height / 2 + size * 0.22);
};
