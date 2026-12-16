import { lang, onLangChange, setLang, t } from '../i18n/index.ts';

/**
 * The nearly invisible interface: a small clock top-left, credits bottom-right.
 * Everything except the credits fades out after a few seconds without input.
 */
export interface HudSource { time: () => number; trains: () => number }

export function createHud(root: HTMLElement, source: HudSource): { creditContainer: HTMLElement } {
  root.innerHTML = `
    <div class="hud-clock autohide" aria-live="off">
      <div class="hud-title"></div>
      <time class="hud-time"></time>
      <div class="hud-count"><span class="hud-count-n">–</span> <span class="hud-count-label"></span></div>
    </div>
    <button class="hud-lang autohide" type="button"></button>
    <footer class="hud-credits">
      <span class="hud-independent"></span>
      <span class="hud-sources">© swisstopo · opentransportdata.swiss · © OpenStreetMap contributors</span>
      <span class="hud-cesium"></span>
    </footer>`;
  const q = <T extends HTMLElement>(sel: string) => root.querySelector(sel) as T;
  const time = q<HTMLTimeElement>('.hud-time');
  const langBtn = q<HTMLButtonElement>('.hud-lang');

  const fmt = new Intl.DateTimeFormat('de-CH', { timeZone: 'Europe/Zurich', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const count = q('.hud-count-n');
  const tick = () => {
    time.textContent = fmt.format(new Date(source.time()));
    count.textContent = String(source.trains());
  };
  tick();
  setInterval(tick, 250);

  const render = () => {
    q('.hud-title').textContent = t('title');
    time.title = t('clockLabel');
    q('.hud-independent').textContent = t('independent');
    langBtn.textContent = t('language');
    q('.hud-count-label').textContent = t('trainsRunning');
  };
  render();
  onLangChange(render);
  langBtn.addEventListener('click', () => setLang(lang() === 'en' ? 'de' : 'en'));

  // Auto-hide: show on any input, hide after 4 s of calm.
  let timer = 0;
  const wake = () => {
    root.classList.remove('idle');
    clearTimeout(timer);
    timer = window.setTimeout(() => root.classList.add('idle'), 4000);
  };
  for (const ev of ['pointermove', 'pointerdown', 'wheel', 'keydown', 'touchstart']) window.addEventListener(ev, wake, { passive: true });
  wake();

  return { creditContainer: q('.hud-cesium') };
}
