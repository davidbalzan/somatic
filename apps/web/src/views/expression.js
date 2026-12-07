// Expression name plus a meter per facial measure.
import { MEASURES } from '../expression.js';

export function createExpressionView(root) {
  root.innerHTML = `
    <p class="label">Expression</p>
    <p data-name class="font-display text-[clamp(30px,3.4vw,40px)] leading-[1.05] font-medium">Neutral</p>
    <div class="mt-3 grid gap-x-5 gap-y-2 sm:grid-cols-2">
      ${MEASURES.map((m) => `
        <div class="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-3 text-[14px]">
          <span class="whitespace-nowrap opacity-80">${m.label}</span>
          <div class="level"><i data-m="${m.key}"></i></div>
        </div>`).join('')}
    </div>`;
  const name = root.querySelector('[data-name]');
  const bars = Object.fromEntries(MEASURES.map((m) => [m.key, root.querySelector(`[data-m=${m.key}]`)]));
  return function update(expr, label) {
    if (name.textContent !== label) name.textContent = label;
    for (const m of MEASURES) {
      bars[m.key].style.width = `${(expr[m.key] * 100).toFixed(1)}%`;
      bars[m.key].classList.toggle('hot', expr[m.key] > 0.45);
    }
  };
}
