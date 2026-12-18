// DOM HUD (read-only view over the sim + sends high-level actions through callbacks).
import type { DomainEvent, WorldState, ScenarioSummary } from '../core/types';
import {
  getValves, getValveByLabel, getBreaker, getTemps, getTrim, getPowerSummary, getResources, getCrewViews,
  getPipeSummary, clockLabel, findMachineByKind, getFires,
} from '../core/selectors';

export interface HudUiState {
  paused: boolean;
  timeScale: number;
  summaryDismissed: boolean;
}

export interface HudCallbacks {
  onAction(action: string, payload?: string): void;
}

const TEMPLATE = `
<div id="hud-tl" class="panel">
  <div class="tl-row">
    <span id="hud-mode" class="badge">行进</span>
    <span id="hud-clock" class="num amber">18:00</span>
    <span id="hud-weather" class="small">晴 14°C</span>
    <span class="grow"></span>
    <span class="tiny muted">寒夜行车 → 芦湾营地</span>
  </div>
  <div class="tl-row" style="margin-top:.3em">
    <span id="hud-speed" class="num">0</span><span class="small muted">km/h</span>
    <span id="hud-gear" class="num">D</span>
    <span class="small muted">定速</span>
    <button class="btn tiny" data-action="speedMinus" title="降低巡航目标">−</button>
    <span id="hud-target" class="num amber small">10 m/s</span>
    <button class="btn tiny" data-action="speedPlus" title="提高巡航目标">+</button>
    <span class="grow"></span>
    <button id="btn-cruise" class="btn tiny" data-action="cruiseToggle">巡航 开</button>
  </div>
  <div class="row" id="hud-route-bar" style="margin-top:.36em">
    <div class="bar bar-amber" style="height:.52em"><i id="hud-route-fill"></i></div>
    <span id="hud-route-text" class="num small" style="white-space:nowrap"></span>
  </div>
</div>

<div id="hud-tc">
  <div id="hud-objs"></div>
  <div id="hud-tip" class="hidden" data-label="提示"></div>
  <div id="hud-alerts"></div>
</div>

<div id="hud-tr">
  <div class="panel" id="panel-thermal">
    <div class="panel-title"><span><i class="ico ico-flame"></i>热管理</span><span id="hud-eng-state" class="badge ok">正常</span></div>
    <div class="row">
      <span class="small" style="width:2.6em">引擎</span>
      <div class="bar" id="eng-bar"><i id="eng-fill"></i><b id="eng-warn-mark"></b><b id="eng-derate-mark"></b></div>
      <span id="hud-eng-temp" class="num temp-big" style="width:2.9em;text-align:right">14°</span>
    </div>
    <div class="row between small" style="margin-top:.34em">
      <span>舱温 <b id="hud-cabin-temp" class="num">14.0°C</b></span>
      <span>车外 <b id="hud-ambient" class="num">14°C</b></span>
    </div>
    <div class="tiny muted" id="hud-heat-hint" style="margin-top:.22em">V_cab 暖舱 · V_rad 散热 · 106° 降额</div>
  </div>

  <div class="panel" id="panel-power">
    <div class="panel-title"><span><i class="ico ico-bolt"></i>电力与储备</span><span id="hud-power-state" class="small muted">—</span></div>
    <div class="row">
      <span class="small" style="width:2.6em">电池</span>
      <div class="bar bar-green" style="height:.56em"><i id="batt-fill"></i></div>
      <span id="hud-batt" class="num tiny" style="width:8.2em;text-align:right;white-space:nowrap">1.90/2.4 kWh</span>
    </div>
    <div id="hud-power-line" class="tiny muted num" style="margin:.18em 0 .24em">发 0.5 kW · 用 0.3 kW</div>
    <div class="row small"><span style="width:2.6em">净水</span><div class="bar bar-blue"><i id="res-water"></i></div><span id="hud-water" class="num tiny" style="width:7.4em;text-align:right;white-space:nowrap"></span></div>
    <div class="row small" style="margin-top:.2em"><span style="width:2.6em">柴油</span><div class="bar bar-amber"><i id="res-fuel"></i></div><span id="hud-fuel" class="num tiny" style="width:7.4em;text-align:right;white-space:nowrap"></span></div>
    <div class="row small" style="margin-top:.2em"><span style="width:2.6em">废水</span><div class="bar bar-green"><i id="res-waste"></i></div><span id="hud-waste" class="num tiny" style="width:7.4em;text-align:right;white-space:nowrap"></span></div>
  </div>
</div>

<div id="hud-bottom">
  <div id="hud-bl" class="panel">
    <div class="panel-title"><span><i class="ico ico-weight"></i>配重与悬挂</span><span id="hud-mass" class="num small amber">0 kg</span></div>
    <div class="axle-row"><span class="axle-label">前轴</span><div class="bar thick bar-blue"><i id="front-fill"></i></div><span id="hud-front" class="axle-val num"></span></div>
    <div class="axle-row"><span class="axle-label">后轴</span><div class="bar thick bar-amber"><i id="rear-fill"></i></div><span id="hud-rear" class="axle-val num"></span></div>
    <div class="row between tiny" style="margin-top:.26em">
      <span class="muted">质心 <b id="hud-com" class="num amber">x 0.00 m</b> · <span id="hud-trim-tag">均衡</span></span>
      <span class="muted" id="hud-com-hint">驻车后可搬压舱桶调配重</span>
    </div>
    <div id="com-rail"><div class="mid"></div><div id="com-marker" style="left:50%"></div></div>
  </div>

  <div id="hud-bc" class="panel">
    <div class="panel-title"><span><i class="ico ico-valve"></i>操作台</span><span class="tiny muted">↑↓ 巡航 · 空格 刹车 · G 换挡 · 车上阀门/断路器/压舱桶可直接点击</span></div>
    <div class="bc-row">
      <button class="btn" id="btn-valve-V_water" data-valve="V_water"><span class="kbd">1</span> 净水阀 <span class="state">开</span></button>
      <button class="btn" id="btn-valve-V_cab" data-valve="V_cab"><span class="kbd">2</span> 暖风阀 <span class="state">关</span></button>
      <button class="btn" id="btn-valve-V_rad" data-valve="V_rad"><span class="kbd">3</span> 散热阀 <span class="state">开</span></button>
      <button class="btn" id="btn-breaker" data-action="breaker"><span class="kbd">K</span> 主断路器 <span class="state" id="breaker-state">合闸</span></button>
    </div>
    <div class="bc-row">
      <button class="btn" id="btn-jack" data-action="jack"><span class="kbd">J</span> <span id="jack-label">展开支腿</span></button>
      <button class="btn" id="btn-spray" data-action="spray"><span class="kbd">Q</span> <span id="spray-label">灭火器</span></button>
      <button class="btn" id="btn-pump" data-action="pump"><span class="kbd">F</span> <span id="pump-label">到营地后抽水</span></button>
      <button class="btn" data-action="summary"><span class="kbd">Tab</span> 结算卡</button>
      <button class="btn" data-action="help"><span class="kbd">H</span> 帮助</button>
    </div>
    <div class="bc-row tight">
      <button class="btn" data-action="time1" id="btn-t1">1×</button>
      <button class="btn" data-action="time2" id="btn-t2">2×</button>
      <button class="btn" data-action="time3" id="btn-t3">3×</button>
      <button class="btn" data-action="pause" id="btn-pause"><span class="kbd">P</span> 暂停</button>
      <span class="bc-sep"></span>
      <button class="btn" data-action="save">存档</button>
      <button class="btn" data-action="load">读档</button>
      <button class="btn" data-action="restart">重开</button>
      <span class="grow"></span>
      <button id="btn-cruise" class="btn" data-action="cruiseToggle">巡航 开</button>
    </div>
  </div>

  <div id="hud-br" class="panel">
    <div class="panel-title"><span><i class="ico ico-crew"></i>船员与作业</span><span class="tiny muted">AI 按优先级自动抢修</span></div>
    <div id="crew-list"></div>
  </div>
</div>

<div id="start-screen">
  <div class="start-card">
    <div class="start-kicker">RV SURVIVAL · 2D CUTAWAY AUTOMATION</div>
    <h1>RV 生存 <span>寒夜行车</span></h1>
    <p class="start-lead">开着一辆会“闹脾气”的房车，穿过寒潮、颠簸和一场旧水管引发的连锁事故——把热、水、电、火与两位船员平安带到芦湾营地。</p>
    <div class="start-grid">
      <div class="start-item"><i class="ico ico-flame big"></i><b>调热</b><span>开 <em>V_cab</em> 暖驾驶室、用 <em>V_rad</em> 散热保引擎；引擎一到 <em>106°C</em> 就会降额限速。</span></div>
      <div class="start-item"><i class="ico ico-valve big"></i><b>止损</b><span>爆管漏水先按 <em>K</em> 断闸或点 <em>1</em> 关净水阀；起火后<em>点击火苗</em>或按 <em>Q</em> 喷灭火器，别让火蔓延！</span></div>
      <div class="start-item"><i class="ico ico-star big"></i><b>拿三星</b><span>通关 ★ · 零起火 ★ · 引擎零降额 ★。驻车后抽水，看 190 kg 把车尾压下去。</span></div>
    </div>
    <div class="start-actions">
      <button id="btn-start" class="btn big-cta" data-action="start"><span class="cta-arrow">▶</span> 出发！<span class="cta-sub">约 2.5 分钟一局</span></button>
      <button id="btn-start-load" class="btn" data-action="load">读取存档</button>
    </div>
    <div class="start-foot" id="start-best">最佳纪录：暂无 —— 来拿第一枚三星吧！</div>
    <div class="start-keys"><span class="kbd">↑</span><span class="kbd">↓</span> 巡航调速 · <span class="kbd">Space</span> 刹车 · <span class="kbd">G</span> 换挡 · <span class="kbd">1</span><span class="kbd">2</span><span class="kbd">3</span> 阀门 · <span class="kbd">K</span> 断路器 · <span class="kbd">Q</span> 灭火器 · <span class="kbd">J</span> 支腿 · <span class="kbd">F</span> 抽水 · <span class="kbd">P</span> 暂停 · <span class="kbd">H</span> 帮助 · 车上阀/断路器/压舱桶可直接点</div>
  </div>
</div>

<div id="toast"></div>
<div id="tooltip" class="hidden"><div class="tt-title"></div><div class="tt-sub"></div></div>

<div id="summary" class="hidden">
  <div class="card" id="sum-card">
    <h2 id="sum-title">通关</h2>
    <div class="sub" id="sum-sub"></div>
    <div class="stars-row">
      <div class="big-stars" id="sum-stars"></div>
      <div class="rank-box"><span class="rank-label">称号</span><b id="sum-rank">新手上路</b></div>
    </div>
    <div class="stats" id="sum-stats"></div>
    <div class="actions">
      <button class="btn on" id="sum-pump" data-action="sumPump">抽水加满水箱</button>
      <button class="btn" data-action="sumClose">继续观察</button>
      <button class="btn off" data-action="sumRestart">重新开始</button>
    </div>
    <div class="note" id="sum-note"></div>
    <div class="sum-best" id="sum-best"></div>
  </div>
</div>

<div id="help" class="hidden">
  <div class="card">
    <h2>《RV 生存 · 寒夜行车》操作台</h2>
    <div class="cols">
      <div>
        <h3>驾驶（定速巡航）</h3>
        <ul>
          <li><b>↑ / ↓（W/S）</b>：巡航目标速度 ±1 m/s（5–16）</li>
          <li><b>空格</b>：按住刹车；<b>G</b>：D/L 挡切换</li>
          <li>终点前会自动减速刹停；停稳后按 <b>J</b> 展开支腿驻车</li>
          <li>驻车后：点压舱桶再点空地板格可搬移压舱物（100 kg/桶），<b>F</b> 抽水加满水箱（+180 kg，车尾变重）</li>
        </ul>
        <h3>热管理（核心取舍）</h3>
        <ul>
          <li><b>V_rad（3）</b>：把引擎废热送往车尾散热器 —— 保引擎，但驾驶室冷</li>
          <li><b>V_cab（2）</b>：把废热引进驾驶室暖风 —— 暖舱，但关掉散热阀后引擎升温，逼近 106°C 会<b>降额限扭</b></li>
          <li>两阀都开：安全但暖得慢；寒夜想快速暖舱可短暂“偷热”，盯着引擎温度表及时切回</li>
        </ul>
      </div>
      <div>
        <h3>故障链（寒夜颠簸段）</h3>
        <ul>
          <li>旧接头 <span class="num">integrity 0.30</span> 经颠簸冲击会裂 → 漏水喷入车厢地板</li>
          <li>积水沿地板流到低位接线盒（≥ 2 L）且生活回路带电 → <b>短路</b>：电池急放、发热、引燃</li>
          <li>先断 <b>主断路器 K</b>（<span class="kbd">K</span>）或先关 <b>净水阀 V_water</b>（<span class="kbd">1</span>）都能掐断链条</li>
          <li><b>灭火器</b>：起火后点击火苗或按 <b>Q</b> 直接喷灭（1.6 s 冷却，2 喷灭一处火）；船员 AI 也会按 灭火 → 关阀 → 补管 → 擦干地板 → 复位断路器 的顺序抢修（更慢、损失更大）</li>
        </ul>
        <h3>其他</h3>
        <ul>
          <li><b>P</b> 暂停 / <b>1× 2× 3×</b> 时间倍率；<b>H</b> 帮助；<b>Tab</b> 结算卡</li>
          <li>悬停车上设备可看提示；鼠标点击阀门、断路器、压舱桶可直接操作</li>
          <li>F1 调试信息 · F2 热成像视图（开发用）</li>
        </ul>
      </div>
    </div>
    <div class="close-row"><button class="btn on" data-action="helpClose">知道了（Esc / H）</button></div>
  </div>
</div>
`;

const TASK_TEXT: Record<string, string> = {
  extinguishFire: '灭火完成', shutValve: '关闭净水阀', patchPipe: '水管修补完成', dryCell: '地板擦干',
  resetBreaker: '复位主断路器', tripBreaker: '断开主断路器', eat: '吃过东西', warmUp: '取暖完毕', idle: '',
};
const VALVE_NAMES: Record<string, string> = { V_water: '净水阀 V_water', V_cab: '暖风阀 V_cab', V_rad: '散热阀 V_rad' };
const ACTIVITY_TEXT: Record<string, string> = { idle: '待命', moving: '走动', working: '作业', stagger: '踉跄', down: '倒地' };

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

interface AlertEntry { text: string; level: 'info' | 'warn' | 'danger'; born: number; el: HTMLElement; }

export class Hud {
  private root: HTMLElement;
  private cb: HudCallbacks;
  private el: Record<string, HTMLElement> = {};
  private cache: Record<string, string> = {};
  private alerts: AlertEntry[] = [];
  private toastUntil = 0;
  private toastText = '';
  private lastStaggerAlert = -1e9;
  private lastSummaryHtml = '';
  private lastCrewHtml = '';
  private lastObjHtml = '';
  private lastTipText = '';
  private lastAlertKey = '';
  private lastAlertAt = -1e9;
  private best: { stars: number; timeS: number } | null = null;
  private now: () => number;

  constructor(root: HTMLElement, cb: HudCallbacks, now: () => number = () => performance.now()) {
    this.root = root;
    this.cb = cb;
    this.now = now;
    root.innerHTML = TEMPLATE;
    root.querySelectorAll<HTMLElement>('[id]').forEach((el) => {
      this.el[el.id] = el;
    });
    root.addEventListener('click', (ev) => {
      const t = ev.target as HTMLElement | null;
      if (!t) return;
      const vb = t.closest('[data-valve]') as HTMLElement | null;
      if (vb) {
        this.cb.onAction('valve', vb.dataset.valve ?? '');
        vb.blur(); // don't leave focus on the button (Space = brake must not re-click it)
        return;
      }
      const ab = t.closest('[data-action]') as HTMLElement | null;
      if (ab) {
        this.cb.onAction(ab.dataset.action ?? '');
        ab.blur();
      }
    });
  }

  // ------------------------------------------------------------------ helpers
  private set(id: string, text: string): void {
    if (this.cache[id] === text) return;
    this.cache[id] = text;
    const e = this.el[id];
    if (e) e.textContent = text;
  }
  private setClass(id: string, cls: string): void {
    const key = 'cls:' + id;
    if (this.cache[key] === cls) return;
    this.cache[key] = cls;
    const e = this.el[id];
    if (e) e.className = cls;
  }
  private setWidth(id: string, pct: number): void {
    const v = `${Math.max(0, Math.min(100, pct)).toFixed(1)}%`;
    const key = 'w:' + id;
    if (this.cache[key] === v) return;
    this.cache[key] = v;
    const e = this.el[id];
    if (e) e.style.width = v;
  }
  private setLeft(id: string, pct: number): void {
    const v = `${pct.toFixed(1)}%`;
    const key = 'l:' + id;
    if (this.cache[key] === v) return;
    this.cache[key] = v;
    const e = this.el[id];
    if (e) e.style.left = v;
  }
  private setDisabled(id: string, dis: boolean): void {
    const e = this.el[id];
    if (e) (e as HTMLButtonElement).disabled = dis;
  }

  showHelp(show: boolean): void {
    this.el.help.classList.toggle('hidden', !show);
  }

  showStart(show: boolean): void {
    this.el['start-screen'].classList.toggle('hidden', !show);
  }

  setBest(best: { stars: number; timeS: number } | null): void {
    this.best = best;
    const txt = best
      ? `最佳纪录：${'★'.repeat(Math.max(0, Math.min(3, best.stars)))}${'☆'.repeat(Math.max(0, 3 - best.stars))} · 用时 ${fmtTime(best.timeS)}`
      : '最佳纪录：暂无 —— 来拿第一枚三星吧！';
    this.el['start-best'].textContent = txt;
    if (this.el['sum-best']) this.el['sum-best'].textContent = best && best.stars > 0 ? txt : '';
  }

  /** Clear run-scoped transient UI (alerts, toast, summary cache) when restarting or loading a save. */
  clearRunState(): void {
    for (const a of this.alerts) a.el.remove();
    this.alerts = [];
    this.lastAlertKey = '';
    this.lastAlertAt = -1e9;
    this.lastSummaryHtml = '';
    this.lastTipText = '__';
    this.lastCrewHtml = '';
    this.lastObjHtml = '';
    this.toastUntil = 0;
    this.el.toast.classList.remove('show');
    this.setTooltip(null);
  }

  setTooltip(tt: { x: number; y: number; title: string; sub: string } | null): void {
    const el = this.el.tooltip;
    if (!tt) {
      el.classList.add('hidden');
      return;
    }
    el.classList.remove('hidden');
    const t = el.querySelector('.tt-title') as HTMLElement;
    const s = el.querySelector('.tt-sub') as HTMLElement;
    if (t.textContent !== tt.title) t.textContent = tt.title;
    if (s.textContent !== tt.sub) s.textContent = tt.sub;
    el.style.left = `${((tt.x / 640) * 100).toFixed(2)}%`;
    el.style.top = `${((tt.y / 360) * 100).toFixed(2)}%`;
  }

  showToast(text: string): void {
    this.toastText = text;
    this.toastUntil = this.now() + 2400;
    const el = this.el.toast;
    el.textContent = text;
    el.classList.add('show');
  }

  pushAlert(text: string, level: 'info' | 'warn' | 'danger' = 'info'): void {
    const now = this.now();
    if (this.lastAlertKey === text && now - this.lastAlertAt < 2500) return;
    this.lastAlertKey = text;
    this.lastAlertAt = now;
    const div = document.createElement('div');
    div.className = `alert ${level === 'info' ? '' : level}`;
    div.textContent = text;
    const box = this.el['hud-alerts'];
    box.appendChild(div);
    this.alerts.push({ text, level, born: now, el: div });
    while (this.alerts.length > 3) {
      const old = this.alerts.shift()!;
      old.el.remove();
    }
  }

  // ------------------------------------------------------------------ events → alerts / toasts
  onEvents(events: DomainEvent[], world: WorldState): void {
    const now = this.now();
    for (const e of events) {
      switch (e.type) {
        case 'commandRejected':
          this.showToast(e.reason);
          break;
        case 'pipeBurst':
          this.pushAlert('旧接头爆裂！水喷进车厢：先断闸 K 或关阀 1 可阻止短路', 'danger');
          break;
        case 'pipeLeakStarted':
          this.pushAlert('净水管泄漏：水正在流进地板', 'warn');
          break;
        case 'shortCircuit':
          this.pushAlert('短路！电池急放、接线盒过热……', 'danger');
          break;
        case 'fireStarted':
          this.pushAlert(`起火！@格${e.cell} 点击火苗或按 Q 喷灭火器（船员也在抢修）`, 'danger');
          break;
        case 'fireSprayed':
          this.pushAlert('灭火器喷出！火势减弱', 'info');
          break;
        case 'fireOut':
          this.pushAlert('明火已扑灭', 'info');
          break;
        case 'breakerTripped':
          this.pushAlert('主断路器 K 跳闸：生活回路断电，灯灭泵停', 'warn');
          break;
        case 'breakerChanged':
          this.pushAlert(e.closed ? '主断路器已合闸：生活供电恢复' : '主断路器已断开', 'info');
          break;
        case 'valveChanged': {
          const name = e.valveKind === 'pipe' ? '净水阀 V_water' : e.edgeId && e.open ? '阀门已开启' : '阀门已关闭';
          void name;
          // resolve label from state
          let label = '阀门';
          if (e.valveKind === 'pipe') label = '净水阀 V_water';
          else {
            const v = getValves(world).find((vv) => vv.kind === 'heat' && vv.edgeId === e.edgeId);
            label = v ? VALVE_NAMES[v.label] ?? v.label : '热管阀';
          }
          this.pushAlert(`${label} 已${e.open ? '开启' : '关闭'}`, 'info');
          break;
        }
        case 'engineDerated':
          this.pushAlert(e.on ? '引擎过热降额！输出受限——打开 V_rad（3）散热阀或关掉 V_cab（2）' : '引擎温度回落，降额解除', e.on ? 'danger' : 'info');
          break;
        case 'machineOverheat':
          if (e.stage === 'warn') this.pushAlert('引擎温度进入预警区（即将降额）', 'warn');
          break;
        case 'crewStagger':
          if (now - this.lastStaggerAlert > 4500) {
            this.lastStaggerAlert = now;
            this.pushAlert('颠簸！船员踉跄，手头作业被打断', 'warn');
          }
          break;
        case 'crewTaskDone': {
          if (e.kind !== 'idle') {
            const cr = world.crew[e.crewId];
            const t = world.taskBoard.tasks[e.taskId];
            void t;
            this.pushAlert(`${cr?.name ?? '船员'}：${TASK_TEXT[e.kind] ?? '任务完成'}`, 'info');
          }
          break;
        }
        case 'crewDown':
          this.pushAlert(`${world.crew[e.crewId]?.name ?? '船员'} 倒地！`, 'danger');
          break;
        case 'arrivedAtPOI':
          this.pushAlert('抵达芦湾营地！车辆正在自动刹停——停稳后按 J 展开支腿驻车', 'info');
          break;
        case 'pumpStarted':
          this.pushAlert('开始抽水：车尾会越来越重——注意后轴载荷与质心变化', 'info');
          break;
        case 'pumpFinished':
          this.pushAlert('净水箱已加满：水都压在车尾——看配重条与后轴压缩变化', 'info');
          break;
        case 'ballastMoved':
          this.pushAlert('压舱物已搬移：质心、前后轴载荷立刻重算', 'info');
          break;
        case 'crewTaskAborted':
          break;
        case 'scenarioEnded':
          if (e.result === 'success') this.pushAlert('通关！已抵达芦湾营地并驻车', 'info');
          else this.pushAlert(`失败：${e.summary.reason}`, 'danger');
          break;
        default:
          break;
      }
    }
  }

  // ------------------------------------------------------------------ per-frame sync
  sync(world: WorldState, ui: HudUiState): void {
    const now = this.now();
    // alerts aging
    for (const a of this.alerts) {
      const age = now - a.born;
      if (age > 8000) {
        a.el.remove();
      } else if (age > 6600) {
        a.el.classList.add('out');
      }
    }
    this.alerts = this.alerts.filter((a) => now - a.born <= 8000);
    // toast
    if (this.toastUntil && now > this.toastUntil) {
      this.toastUntil = 0;
      this.el.toast.classList.remove('show');
    }

    // ---------------- top-left
    const veh = world.vehicle;
    const mode = veh.mode === 'parked' ? '驻车' : '行进';
    this.set('hud-mode', mode);
    this.setClass('hud-mode', `badge${veh.mode === 'parked' ? ' parked' : ''}`);
    this.set('hud-clock', clockLabel(world));
    const amb = world.weather.ambientC;
    this.set('hud-weather', `${world.weather.current === 'coldNight' || amb < 5 ? '寒夜' : '黄昏'} ${amb >= 0 ? '' : '−'}${Math.abs(amb).toFixed(0)}°C`);
    this.set('hud-speed', `${Math.round(Math.abs(veh.vx) * 3.6)}`);
    this.set('hud-gear', veh.gear);
    this.setClass('hud-gear', `num${veh.gear === 'L' ? ' low' : ''}`);
    this.set('hud-target', `${veh.cruise.targetMps.toFixed(1)} m/s`);
    const cruiseBtn = this.el['btn-cruise'];
    this.setClass('btn-cruise', `btn ${veh.cruise.enabled ? 'on' : 'off'}`);
    if (cruiseBtn.textContent !== (veh.cruise.enabled ? '巡航 开' : '巡航 关')) cruiseBtn.textContent = veh.cruise.enabled ? '巡航 开' : '巡航 关';
    const route = world.route;
    const total = Math.max(1, world.road.poiX - world.road.startX);
    const prog = Math.max(0, Math.min(1, (veh.x - world.road.startX) / total));
    this.setWidth('hud-route-fill', prog * 100);
    this.set(
      'hud-route-text',
      route.arrivedPoiId ? `已抵达 ${world.road.poiName}` : `距${world.road.poiName} ${Math.max(0, world.road.poiX - veh.x).toFixed(0)} m`,
    );

    // ---------------- objectives
    const objs = world.scenario.objectives;
    const objHtml = ['arrive', 'park', 'refill']
      .filter((k) => objs[k])
      .map((k) => {
        const o = objs[k];
        const extra = k === 'refill' ? ` ${Math.round(o.value * 100)}%` : '';
        return `<span class="obj-chip${o.done ? ' done' : ''}"><span class="mark">${o.done ? '✓' : '○'}</span>${o.label}${extra}</span>`;
      })
      .join('');
    const zeroFire = world.scenario.stats.firesStarted === 0;
    const zeroDerate = world.flags.everDerated !== true;
    const liveStars =
      `<span class="obj-chip bonus${zeroFire ? ' done' : ' lost'}"><span class="mark">★</span>零起火</span>` +
      `<span class="obj-chip bonus${zeroDerate ? ' done' : ' lost'}"><span class="mark">★</span>引擎零降额</span>`;
    const objHtmlAll = objHtml + `<span class="obj-sep"></span>` + liveStars;
    if (objHtmlAll !== this.lastObjHtml) {
      this.lastObjHtml = objHtmlAll;
      this.el['hud-objs'].innerHTML = objHtmlAll;
    }
    // tip (hazard override with urgent styling)
    const tip = world.scenario.activeTip;
    const firesNow = getFires(world);
    const leakingNow = world.pipes.edges.some((e) => e && e.leakRateKgPerS > 0.001);
    let tipText = tip ? tip.text : '';
    let tipUrgent = false;
    let tipLabel = '提示';
    if (firesNow.length > 0) {
      tipText = '起火！点击火苗或按 Q 喷灭火器（有冷却，2 喷灭一处）；按 K 断闸可切断电源——别让火蔓延！';
      tipUrgent = true; tipLabel = '火警';
    } else if (leakingNow && getValveByLabel(world, 'V_water')?.open) {
      tipText = '爆管漏水！按 1 关闭 V_water 或按 K 断闸切断生活回路；水淹到接线盒就会短路起火，也可以点击火苗用灭火器。';
      tipUrgent = true; tipLabel = '紧急';
    }
    const tipKey = `${tipUrgent ? 1 : 0}|${tipLabel}|${tipText}`;
    if (tipKey !== this.lastTipText) {
      this.lastTipText = tipKey;
      const el = this.el['hud-tip'];
      if (tipText) {
        el.textContent = tipText;
        el.classList.remove('hidden');
        el.classList.toggle('urgent', tipUrgent);
        el.dataset.label = tipLabel;
      } else {
        el.classList.add('hidden');
      }
    }

    // ---------------- thermal
    const temps = getTemps(world);
    const engRatio = Math.max(0, Math.min(1, temps.engineC / 140));
    this.setWidth('eng-fill', engRatio * 100);
    const warnAt = temps.derateC - 8;
    let barCls = 'bar';
    let stateText = '正常';
    let stateCls = 'badge ok';
    if (veh.engine.derated) {
      barCls = 'bar bar-red';
      stateText = '降额限扭';
      stateCls = 'badge danger';
    } else if (temps.engineC >= temps.derateC - 2) {
      barCls = 'bar bar-red';
      stateText = '即将降额';
      stateCls = 'badge danger';
    } else if (temps.engineC >= warnAt) {
      barCls = 'bar bar-amber';
      stateText = '过热预警';
      stateCls = 'badge warn';
    } else {
      barCls = 'bar bar-amber';
    }
    this.setClass('eng-bar', barCls);
    this.set('hud-eng-state', stateText);
    this.setClass('hud-eng-state', stateCls);
    this.setLeft('eng-warn-mark', (warnAt / 140) * 100);
    this.setLeft('eng-derate-mark', (temps.derateC / 140) * 100);
    this.set('hud-eng-temp', `${temps.engineC.toFixed(0)}°`);
    this.set('hud-cabin-temp', `${temps.cabinC.toFixed(1)}°C`);
    this.setClass('hud-cabin-temp', `num ${temps.cabinC < 12 ? 'teal' : temps.cabinC > 34 ? 'red' : 'green'}`);
    this.set('hud-ambient', `${amb >= 0 ? '' : '−'}${Math.abs(amb).toFixed(0)}°C`);
    this.setClass('hud-ambient', `num ${amb < 5 ? 'teal' : 'amber'}`);

    // ---------------- power & resources
    const ps = getPowerSummary(world);
    this.setWidth('batt-fill', ps.capKWh > 0 ? (ps.socKWh / ps.capKWh) * 100 : 0);
    this.set('hud-batt', `${ps.socKWh.toFixed(2)}/${ps.capKWh.toFixed(1)} kWh`);
    const brNow = getBreaker(world);
    const loadStarved = ps.demandW > 1 && ps.servedW < ps.demandW * 0.95 - 1;
    let powerState = '待机';
    if (ps.faultW > 1) powerState = '短路故障';
    else if (brNow && !brNow.closed && loadStarved) powerState = '生活回路断电';
    else if (!veh.engine.running) powerState = loadStarved ? '电池供电·掉电' : '电池供电';
    else if (loadStarved) powerState = '供电不足·掉电';
    else powerState = '引擎发电中';
    this.set('hud-power-state', powerState);
    this.setClass('hud-power-state', `small ${ps.faultW > 1 ? 'red' : ps.servedW < ps.demandW * 0.95 - 1 ? 'orange' : 'muted'}`);
    let powerLine = `发 ${(ps.genW / 1000).toFixed(2)} kW · 用 ${(ps.servedW / 1000).toFixed(2)} kW`;
    if (ps.faultW > 1) powerLine += ` · 短路 −${(ps.faultW / 1000).toFixed(1)} kW`;
    else if (ps.chargeW > 1) powerLine += ` · 充 +${(ps.chargeW / 1000).toFixed(2)} kW`;
    else if (ps.dischargeW > 1) powerLine += ` · 放 −${(ps.dischargeW / 1000).toFixed(2)} kW`;
    this.set('hud-power-line', powerLine);
    const res = getResources(world);
    this.setWidth('res-water', res.waterCapKg > 0 ? (res.waterKg / res.waterCapKg) * 100 : 0);
    this.set('hud-water', `${res.waterKg.toFixed(0)}/${res.waterCapKg} kg`);
    this.setWidth('res-fuel', res.fuelCapKg > 0 ? (res.fuelKg / res.fuelCapKg) * 100 : 0);
    this.set('hud-fuel', `${res.fuelKg.toFixed(1)}/${res.fuelCapKg} kg`);
    this.setWidth('res-waste', res.wasteCapKg > 0 ? (res.wasteKg / res.wasteCapKg) * 100 : 0);
    this.set('hud-waste', `${res.wasteKg.toFixed(0)}/${res.wasteCapKg} kg`);

    // ---------------- valves / breaker / actions
    for (const label of ['V_water', 'V_cab', 'V_rad']) {
      const v = getValveByLabel(world, label);
      const id = `btn-valve-${label}`;
      const open = !!v?.open;
      this.setClass(id, `btn ${open ? 'on' : 'off'}`);
      this.set(`${id}-state`, open ? '开' : '关');
    }
    // state spans need ids: patch via query each sync (cheap)
    for (const label of ['V_water', 'V_cab', 'V_rad']) {
      const v = getValveByLabel(world, label);
      const btn = this.el[`btn-valve-${label}`];
      const st = btn?.querySelector('.state') as HTMLElement | null;
      if (st) {
        const txt = v?.open ? '开' : '关';
        if (st.textContent !== txt) st.textContent = txt;
      }
    }
    const br = getBreaker(world);
    if (br) {
      let cls = 'btn wide on';
      let text = '合闸';
      if (br.tripped) { cls = 'btn danger'; text = '已跳闸 · 复位'; }
      else if (br.awaitReset) { cls = 'btn hot'; text = '已断开 · 复位'; }
      else if (br.closed) { cls = br.tripProgress > 0.02 ? 'btn hot' : 'btn on'; text = br.tripProgress > 0.02 ? `故障 ${Math.round(br.tripProgress * 100)}%` : '合闸'; }
      else { cls = 'btn off'; text = '断开 · 合闸'; }
      this.setClass('btn-breaker', cls);
      this.set('breaker-state', text);
    }
    const parked = veh.mode === 'parked';
    const deploying = veh.jacks.target === 'deployed' && !parked;
    this.setClass('btn-jack', `btn ${parked ? 'on' : deploying ? 'active' : ''}`);
    this.set('jack-label', parked ? '收回支腿' : deploying ? `展开中 ${Math.round(veh.jacks.progress * 100)}%` : '展开支腿');
    this.setDisabled('btn-jack', deploying);
    const tank = findMachineByKind(world, 'waterTank')?.tank;
    const pump = world.scenario.pump;
    const canPump = !!world.route.arrivedPoiId && parked && !!tank && tank.kg < tank.capacityKg - 0.5;
    const pumping = !!pump?.running;
    this.setDisabled('btn-pump', !canPump || pumping);
    let pumpLabel = '抽水加满';
    if (pumping) pumpLabel = `抽水中 ${tank ? tank.kg.toFixed(0) : ''}`;
    else if (tank && tank.kg >= tank.capacityKg - 0.5) pumpLabel = '水箱已满';
    else if (world.route.arrivedPoiId && parked) pumpLabel = '抽水加满';
    else pumpLabel = '到营地后抽水';
    this.setClass('btn-pump', `btn ${canPump && !pumping ? 'active' : ''}`);
    this.set('pump-label', pumpLabel);
    // extinguisher button
    {
      const firesBtn = getFires(world);
      const cd = typeof world.flags.fireSprayCooldownS === 'number' ? world.flags.fireSprayCooldownS : 0;
      const canSpray = firesBtn.length > 0 && cd <= 0.001;
      this.setDisabled('btn-spray', !canSpray);
      this.setClass('btn-spray', `btn ${canSpray ? 'danger' : cd > 0.001 && firesBtn.length > 0 ? 'off' : ''}`);
      this.set('spray-label', cd > 0.001 && firesBtn.length > 0 ? `冷却 ${cd.toFixed(1)}s` : firesBtn.length > 0 ? '灭火喷雾!' : '灭火器');
    }
    // time buttons
    this.setClass('btn-t1', `btn ${!ui.paused && ui.timeScale === 1 ? 'active' : ''}`);
    this.setClass('btn-t2', `btn ${!ui.paused && ui.timeScale === 2 ? 'active' : ''}`);
    this.setClass('btn-t3', `btn ${!ui.paused && ui.timeScale === 3 ? 'active' : ''}`);
    this.setClass('btn-pause', `btn ${ui.paused ? 'active' : ''}`);

    // ---------------- trim & suspension
    const trim = getTrim(world);
    this.set('hud-mass', `${trim.totalKg.toFixed(0)} kg`);
    this.setWidth('front-fill', trim.frontPct * 100);
    this.setWidth('rear-fill', (1 - trim.frontPct) * 100);
    this.set('hud-front', `${(trim.frontLoadN / 9.81).toFixed(0)} kg · ${(trim.frontCompM * 100).toFixed(1)} cm`);
    this.set('hud-rear', `${(trim.rearLoadN / 9.81).toFixed(0)} kg · ${(trim.rearCompM * 100).toFixed(1)} cm`);
    this.set('hud-com', `x ${trim.comX >= 0 ? '+' : '−'}${Math.abs(trim.comX).toFixed(2)} m`);
    this.set('hud-trim-tag', trim.trim > 0.04 ? '后重' : trim.trim < -0.04 ? '前重' : '均衡');
    this.set('hud-com-hint', parked ? '点压舱桶 → 点空地板格搬移（调配重）' : '驻车后可搬压舱桶调配重');
    this.setLeft('com-marker', Math.max(0, Math.min(1, (trim.comX + 3) / 6)) * 100);

    // ---------------- crew chips
    const views = getCrewViews(world);
    const crewHtml = views
      .map((v) => {
        const down = v.activity === 'down' || v.needs.health <= 0;
        const tempCls = v.needs.bodyTempC < 35.4 ? 'teal' : v.needs.bodyTempC < 36.0 ? 'amber' : 'green';
        const label = down ? '倒地' : v.taskLabel || ACTIVITY_TEXT[v.activity] || '待命';
        return `<div class="crew-chip${down ? ' down' : ''}">
          <span class="dot" style="background:${v.shirt}"></span>
          <span><span class="cname">${v.name}</span> <span class="ctask">${label}</span></span>
          <span class="cstat num"><span class="${tempCls}">${v.needs.bodyTempC.toFixed(1)}°C</span> <span class="muted">${ACTIVITY_TEXT[v.activity] ?? ''}</span></span>
          <div class="hbar"><i style="width:${Math.round(Math.max(0, Math.min(1, v.needs.health)) * 100)}%;background:${v.needs.health < 0.5 ? '#ff8a72' : '#8fe08a'}"></i></div>
        </div>`;
      })
      .join('');
    if (crewHtml !== this.lastCrewHtml) {
      this.lastCrewHtml = crewHtml;
      this.el['crew-list'].innerHTML = crewHtml;
    }

    // ---------------- summary modal
    const sum = world.scenario.summary;
    const showSum = !!sum && !ui.summaryDismissed;
    const sumKey = showSum && sum ? JSON.stringify(sum) + '|' + (tank ? tank.kg.toFixed(1) : '') + '|' + (pumping ? '1' : '0') + '|' + (this.best ? this.best.stars + ':' + this.best.timeS.toFixed(1) : '') : '';
    if (sumKey !== this.lastSummaryHtml) {
      this.lastSummaryHtml = sumKey;
      if (showSum && sum) this.renderSummary(sum, world, tank?.kg ?? 0, tank?.capacityKg ?? 0, pumping);
    }
    this.el.summary.classList.toggle('hidden', !showSum);
  }

  private renderSummary(sum: ScenarioSummary, world: WorldState, tankKg: number, tankCap: number, pumping: boolean): void {
    const card = this.el['sum-card'];
    const ok = sum.result === 'success';
    card.classList.toggle('failed', !ok);
    this.el['sum-title'].textContent = ok ? '抵达芦湾营地 · 通关！' : '旅途中断';
    this.el['sum-sub'].textContent = `${sum.reason} · 用时 ${fmtTime(sum.timeS)} · ${world.scenario.title}`;
    const stars = Math.max(0, Math.min(3, sum.stars ?? 0));
    this.el['sum-stars'].innerHTML = [0, 1, 2].map((i) => `<span class="st${i < stars ? ' on' : ''}">★</span>`).join('');
    this.el['sum-rank'].textContent = sum.rank ?? '';
    const rows: [string, string, boolean?][] = [
      ['零起火奖励', sum.zeroFire ? '★ 达成' : '☆ 未达成', sum.zeroFire],
      ['引擎零降额', sum.zeroDerate ? '★ 达成' : '☆ 未达成', sum.zeroDerate],
      ['起火次数', `${sum.firesStarted} 次`],
      ['短路次数', `${sum.shortCircuits} 次`],
      ['断路器跳闸', `${sum.breakerTrips} 次`],
      ['水管爆裂', `${sum.pipeBursts} 次`],
      ['船员完成任务', `${sum.crewTasksDone} 项`],
      ['船员最低体温', `${sum.minBodyTempC.toFixed(1)} °C`],
      ['剩余电量', `${sum.batterySOCkWh.toFixed(2)} kWh`],
      ['净水（出发 → 到达）', `${sum.waterStartKg.toFixed(0)} → ${sum.waterKg.toFixed(0)} kg`],
      ['剩余柴油', `${sum.fuelKg.toFixed(1)} kg`],
      ['当前净水 / 容量', `${tankKg.toFixed(0)} / ${tankCap} kg`],
      ['质心位移（相对出发）', `${sum.comShiftM >= 0 ? '+' : '−'}${Math.abs(sum.comShiftM * 100).toFixed(1)} cm`],
      ['后轴增载', `${sum.rearLoadDeltaN >= 0 ? '+' : '−'}${Math.abs(sum.rearLoadDeltaN).toFixed(0)} N`],
    ];
    this.el['sum-stats'].innerHTML = rows
      .map(([k, v, hl]) => `<div class="stat${hl ? ' hl' : ''}"><span>${k}</span><b>${v}</b></div>`)
      .join('');
    const pumpBtn = this.el['sum-pump'] as HTMLButtonElement;
    const needKg = Math.max(0, tankCap - tankKg);
    if (ok && needKg > 0.5) {
      pumpBtn.classList.remove('hidden');
      pumpBtn.disabled = pumping;
      pumpBtn.textContent = pumping ? '抽水中……' : `抽水加满水箱（+${needKg.toFixed(0)} kg 压在车尾）`;
    } else {
      pumpBtn.classList.add('hidden');
    }
    this.el['sum-note'].textContent = ok
      ? needKg > 0.5
        ? `现在车已停稳并放下支腿：先别急着重开——点「抽水加满水箱」，看 ${needKg.toFixed(0)} kg 水压到车尾后，后轴压缩、轴荷条与质心标记怎样立刻变化。`
        : '净水箱已加满：观察左侧配重条的质心标记与前后轴压缩变化。'
      : '按「重新开始」再挑战一次：注意寒夜里用 V_rad（3）/ V_cab（2）把引擎温度与舱温都管住。';
  }
}
