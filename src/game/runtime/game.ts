import { BODY } from '../config/tunables';
import { Scene, Vector3, WebGLRenderer, NoToneMapping, PCFShadowMap, LinearSRGBColorSpace, Color } from 'three';
import { degrade, isIntegrated, MAX_TIER, type Graphics, type Settings } from '@/shared/settings';
import { CameraRig } from '../camera/rig';
import { Player, wrap } from '../character/player';
import { InputBuffer, type InputFrame } from '../input/buffer';
import { Devices } from '../input/devices';
import { initPhysics, PhysicsWorld } from '../physics/physics';
import { Environment, shared } from '../render/env';
import { HeroView } from '../render/heroView';
import { AudioEngine, type Cue } from '../audio/audio';
import { Combat } from '../combat/combat';
import { COMBAT } from '../combat/data';
import { Director } from '../missions/director';
import { newSave, writeSave, type SaveData } from '../missions/save';
import { START } from '../missions/data';
import { Pipeline } from '../render/pipeline';
import { Props } from '../render/props';
import { CrowdView } from '../render/crowd';
import { Signs } from '../render/signs';
import { EnemyView } from '../render/enemyView';
import { Fx, Markers } from '../render/fx';
import { ObjectiveView } from '../render/objectiveView';
import { Sun } from '../render/sun';
import { TileView } from '../render/tileView';
import { Telemetry } from '../telemetry/metrics';
import { Surface, WorldStore } from '../world/store';
import { RoadGraph } from '../world/roads';
import { CitySim } from '../world/traffic';
import { Streamer } from '../world/streamer';
import { FixedClock } from './loop';

export interface Notice { kind: 'toast' | 'banner' | 'deny'; text: string; sub?: string }

export class Game {
  readonly gl: WebGLRenderer; readonly scene = new Scene(); readonly phys: PhysicsWorld; readonly store: WorldStore; readonly player: Player; readonly rig: CameraRig; readonly input: InputBuffer; readonly devices: Devices; readonly env: Environment; readonly sun: Sun; readonly tiles = new TileView(); readonly streamer: Streamer; readonly pipe: Pipeline; readonly hero = new HeroView(); readonly props = new Props(); readonly graph = new RoadGraph(); readonly city = new CitySim(this.graph); readonly crowd = new CrowdView(); readonly signs = new Signs(); readonly clock = new FixedClock(); readonly tele: Telemetry; readonly combat: Combat; readonly director: Director; readonly audio = new AudioEngine(); readonly foes = new EnemyView(); readonly fx = new Fx(); readonly markers = new Markers(); readonly objects = new ObjectiveView();
  /** Discrete notices for the interface. Set by the UI; never called per frame. */
  onNotice?: (n: Notice) => void; onAction?: (a: 'pause' | 'map' | 'photo' | 'debug' | 'offer' | 'result') => void; /** Last web result, for the reticle. `t` is runtime seconds. */ readonly webCue: { kind: 'hit' | 'stick' | 'miss' | 'range' | 'blocked'; t: number } = { kind: 'miss', t: -9 }; onFrame?: (dt: number) => void; menuCam = false; private hurt = 0; private fade = 0; private steamAt: { x: number; y: number; z: number }[] = []; private steamCheck = 0; private handV = new Vector3(); private dyn = 1; private dynT = 0; private over = 0; private gfx!: Graphics; tier = 0; /** Unmasked GPU name, or '' when the browser hides it. */ readonly gpuName: string; private saveT = 0; 
  private raf = 0; private last = 0; running = false; private disposed = false; private look = { x: 0, y: 0 }; private rpos = new Vector3(); private col = new Color(); time = 0; hour = 16.4;
  private constructor(readonly canvas: HTMLCanvasElement, public settings: Settings) {
    this.gl = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false }); this.gl.toneMapping = NoToneMapping; this.gl.outputColorSpace = LinearSRGBColorSpace; this.gl.shadowMap.enabled = true; this.gl.shadowMap.type = PCFShadowMap; this.gl.info.autoReset = false; { const c = this.gl.getContext(), x = c.getExtension('WEBGL_debug_renderer_info'); this.gpuName = String(c.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : c.RENDERER) ?? ''); }
    this.phys = new PhysicsWorld(); this.store = new WorldStore(this.phys); this.player = new Player(this.phys, this.store); this.city.ground = (x, z) => this.store.ground(x, z); this.rig = new CameraRig(this.phys); this.input = new InputBuffer(settings.bindings); this.devices = new Devices(canvas, this.input); this.env = new Environment(this.gl); this.sun = new Sun(settings.graphics.shadows, 420); this.streamer = new Streamer(this.store, this.phys, this.tiles); this.pipe = new Pipeline(this.gl); this.tele = new Telemetry(this.gl); this.combat = new Combat(this.phys, this.store); this.director = new Director(this.phys, this.store, this.combat, this.graph, newSave());
    this.scene.add(this.env.dome, this.sun.light, this.tiles.root, this.props.root, this.crowd.root, this.signs.root, this.hero.root, this.foes.root, this.fx.root, this.markers.root, this.objects.root); this.tiles.onTile = (e, on) => { if (e.lod) return; this.signs.onTile(e, on); if (on) this.graph.addTile(e); else this.graph.removeTile(e.key); }; this.apply(settings);
  }
  static async create(canvas: HTMLCanvasElement, s: Settings) { await initPhysics(); const g = new Game(canvas, s); await g.streamer.init(); return g; }

  /** Starts a fresh story or restores a validated save. Call load() afterwards. */
  begin(save: SaveData | null) {
    this.combat.clear(); this.director.abandon(true); this.director.save = save ? structuredClone(save) : newSave(); this.director.perks(this.player); const s = this.director.save, ok = save !== null && this.streamer.covered(s.pos[0], s.pos[2]);
    if (ok) this.spawn(s.pos[0], s.pos[1] + 0.05, s.pos[2], s.yaw); else this.spawn(START.x, 18.5, START.z, START.yaw);
  }
  /** Persists the last safe standing position, never a mid-air one. */
  persist() { const s = this.director.save, p = this.player; s.pos = [p.safe.x, p.safe.y, p.safe.z]; s.yaw = p.safeYaw; s.hour = this.env.hour; return writeSave(s); }

  apply(s: Settings) {
    this.settings = s; this.input.bind(s.bindings); this.input.toggleGrapple = s.toggleGrapple; this.player.autoWall = s.autoWall; this.player.assist = s.swingAssist; this.env.set(s.hour, s.weather === 'rain' ? 1 : s.weather === 'overcast' ? 0.6 : 0); shared.uWet.value = s.weather === 'rain' ? 1 : 0;
    this.pipe.scale = s.graphics.scale; this.tier = this.over = 0; this.quality(); this.audio.apply(s); this.hour = s.hour; this.dyn = 1; this.resize();
  }
  /** Slow establishing shot behind the main menu. */
  private orbit() { const t = this.settings.access.reducedMotion ? 0 : Math.sin(this.time * .08) * .35, p = this.player.pos, c = this.rig.cam; c.position.set(p.x + 30 + Math.sin(t) * 26, p.y + 204 + Math.sin(t * 1.7) * 8, p.z + 60 + Math.cos(t) * 26); c.rotation.set(-0.235 + Math.sin(t * 1.3) * 0.04, -0.5 + Math.sin(t * 2) * 0.22, 0); c.updateMatrixWorld(); }
  resize() { const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight; this.gl.setPixelRatio(1); this.gl.setSize(w, h, false); this.rig.cam.aspect = w / h; this.rig.cam.updateProjectionMatrix(); this.pipe.configure(this.gfx, w, h, this.menuCam ? Math.max(.95, this.pipe.scale) : this.pipe.scale); }

  spawn(x: number, y: number, z: number, yaw: number) { this.player.spawn(new Vector3(x, y, z), yaw); this.rig.snap(this.player.pos, yaw); this.hero.snap(); }
  /** Reserve the last fifth for shader compilation and three warm-up frames. */
  async load(progress: (k: number) => void) {
    while (!this.disposed) {
      this.streamer.update(this.player.pos, this.player.vel, 12);
      this.phys.step();
      const k = this.streamer.readiness(this.player.pos);
      progress(.8 * k);
      if (k >= .999) break;
      await new Promise(resolve => setTimeout(resolve, 16));
    }
    if (this.disposed) return;
    this.phys.step();
    EnemyView.prebuild();
    for (let i = 0; i < 24; i++) this.props.update(this.player.pos, this.tiles.version, () => this.tiles.near());
    this.env.bake(this.scene);
    await this.gl.compileAsync(this.scene, this.rig.cam);
    if (this.disposed) return;
    progress(.91);
    for (let i = 1; i <= 3 && !this.disposed; i++) {
      this.render(0, 1 / 60);
      progress(.91 + .03 * i);
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }

  /** 'play' simulates; 'hold' keeps rendering a frozen world; 'photo' adds the free camera. */
  mode: 'play' | 'hold' | 'photo' = 'hold';
  setMode(m: Game['mode']) {
    if (m === this.mode) return; this.mode = m; this.input.clear(); this.input.sample(); this.clock.reset(); this.devices.enabled = m !== 'hold'; this.last = performance.now(); this.tele.reset();
    if (m === 'photo') { const c = this.rig.cam; this.rig.photo = { pos: c.position.clone(), yaw: this.rig.yaw, pitch: this.rig.pitch, fov: c.fov, roll: 0 }; } else { this.rig.photo = null; const g = this.pipe.grade; g.uFocusOn.value = 0; g.uLook.value = 0; }
    if (m === 'play') this.audio.resume(); else this.audio.suspend();
  }
  /** Photo-mode controls from the UI. Tilt in degrees; focus 0 disables depth of field. */
  setPhoto(o: { fov: number; roll: number; focus: number; look: number; hour?: number }) { const q = this.rig.photo, g = this.pipe.grade; if (!q) return; q.fov = o.fov; q.roll = (o.roll * Math.PI) / 180; g.uFocusOn.value = o.focus > 0 ? 1 : 0; g.uFocus.value = o.focus; g.uLook.value = o.look; if (o.hour !== undefined) this.env.set(o.hour, this.env.weather); }
  setMenuCam(on: boolean) {
    if (this.menuCam === on) return;
    this.menuCam = on;
    this.pipe.grade.uFocusOn.value = on ? 1 : 0;
    this.resize();
  }
  /** Connects the interface. Returns a disconnect function; a newer connection is never torn down by an older one. */
  connect(h: { notice: NonNullable<Game['onNotice']>; action: NonNullable<Game['onAction']>; caption: (s: string) => void; lock: (l: boolean) => void; lockError: () => void }) {
    this.onNotice = h.notice; this.onAction = h.action; this.audio.captions = h.caption; this.devices.onLockChange = h.lock; this.devices.onLockError = h.lockError;
    return () => { if (this.onNotice !== h.notice) return; this.onNotice = this.onAction = undefined; this.audio.captions = null; this.devices.onLockChange = this.devices.onLockError = undefined; };
  }
  setFrameHook(f: (dt: number) => void) { this.onFrame = f; return () => { if (this.onFrame === f) this.onFrame = undefined; }; }
  private flyPhoto(dt: number) {
    const q = this.rig.photo!, i = this.input.sample(), s = (i.held('sprint') ? 26 : 8) * dt, cp = Math.cos(q.pitch), f = this.handV.set(-Math.sin(q.yaw) * cp, Math.sin(q.pitch), -Math.cos(q.yaw) * cp); q.pos.addScaledVector(f, i.moveY * s); q.pos.x += Math.cos(q.yaw) * i.moveX * s; q.pos.z -= Math.sin(q.yaw) * i.moveX * s; q.pos.y += ((i.held('jump') ? 1 : 0) - (i.held('crouch') ? 1 : 0)) * s;
    const p = this.player.pos, d = q.pos.distanceTo(p); if (d > 90) q.pos.sub(p).multiplyScalar(90 / d).add(p); const g = this.store.ground(q.pos.x, q.pos.z); if (g !== null) q.pos.y = Math.max(q.pos.y, g + 0.3); if (i.pressed('photo') || i.pressed('pause')) this.onAction?.('photo');
  }
  start() { if (this.running || this.disposed) return; this.running = true; this.devices.enabled = this.mode !== 'hold'; this.last = performance.now(); this.clock.reset(); this.tele.reset(); const loop = (t: number) => { if (!this.running) return; this.raf = requestAnimationFrame(loop); this.frame(t); }; this.raf = requestAnimationFrame(loop); }
  stop() { this.running = false; this.devices.enabled = false; cancelAnimationFrame(this.raf); this.input.clear(); }

  frame(now: number) {
    const ms = now - this.last, dt = Math.min(Math.max(ms / 1000, 0), 0.25); this.last = now; const t0 = performance.now(); this.time += dt; this.devices.poll(dt, this.settings); this.input.takeLook(this.look); this.rig.input(this.look.x, this.look.y, this.settings); if (this.mode === 'play') this.director.feat('look', Math.hypot(this.look.x, this.look.y) / 300);
    if (this.mode !== 'play') { if (this.mode === 'photo') this.flyPhoto(dt); this.streamer.update(this.player.pos, this.player.vel); this.render(1, this.menuCam ? dt : 0); this.tele.frame(ms, 0, performance.now() - t0); this.onFrame?.(dt); return; }
    const cam = { yaw: this.rig.yaw, aim: this.rig.aim, eye: this.rig.cam.position }, p = this.player;
    // Hit-stop slows the whole simulation briefly; the clock stays fixed-step.
    const c = this.combat; c.focus = Math.max(0, c.focus - dt); const slow = c.hitStop > 0 ? 0.12 : c.focus > 0 ? COMBAT.focusScale : 1; c.hitStop = Math.max(0, c.hitStop - dt);
    const alpha = this.clock.advance(dt * slow, (h) => { const inp = this.input.sample(); this.hotkeys(inp); if (this.mode !== 'play') return; c.tick(inp, p, cam, h); p.tick(inp, cam, h); this.director.tick(p, inp, h); if (this.combat.engaged) this.city.alarm(p.pos.x, p.pos.z); this.city.view = { x: -Math.sin(this.rig.yaw), z: -Math.cos(this.rig.yaw) }; this.city.step(h, p.pos.x, p.pos.y, p.pos.z); if (p.state !== 'vault' && p.state !== 'ledge') { const k = this.city.push(p.pos.x, p.pos.y - BODY.feet, p.pos.z, BODY.radius); if (k) p.shove(k.x, k.z); } this.phys.step(); this.drain(); }); const simMs = performance.now() - t0;
    this.rig.lock = c.lock ? c.lock.pos : null; this.cosmetics(dt); if ((this.saveT += dt) > 20 && p.grounded) { this.saveT = 0; this.persist(); }
    this.streamer.update(this.player.pos, this.player.vel); this.render(alpha, dt); this.tele.frame(ms, simMs, performance.now() - t0); this.scaleResolution(dt); this.onFrame?.(dt);
  }
  private hotkeys(i: InputFrame) { for (const a of ['pause', 'map', 'photo', 'debug'] as const) if (i.pressed(a)) this.onAction?.(a); }
  private pan(p: Vector3) { const d = this.handV.copy(p).sub(this.rig.cam.position); const l = d.length() || 1; return ((d.x * Math.cos(this.rig.yaw) - d.z * Math.sin(this.rig.yaw)) / l) * Math.min(1, l / 4) * 0.8; }

  /** People nearby react, unless it happens well above them. */
  private startle(at: Vector3, strength: number) { if (at.y - (this.store.ground(at.x, at.z) ?? at.y) < 4) this.city.scare(at.x, at.z, strength); }
  /** Turns simulation events into feedback and objective progress. */
  private drain() {
    const p = this.player, A = this.audio, D = this.director, cue = (c: Cue, k = 1, at?: Vector3) => A.play(c, at ? k * Math.min(1, 14 / (4 + at.distanceTo(p.pos))) : k, at ? this.pan(at) : 0);
    for (const e of p.events.splice(0)) switch (e.type) {
      case 'land': D.feat('land'); this.hero.onLand(e.power, e.hard); if (e.power > 5) { cue(e.hard ? 'hardland' : 'land', Math.min(1, e.power / 22)); this.fx.dust(this.feet(), Math.min(1, e.power / 30)); if (e.power > 9) this.startle(p.pos, Math.min(1, e.power / 26)); } if (e.hard) this.rig.impulse(0.8); break;
      case 'step': cue(e.surface === Surface.Grass || e.surface === Surface.Water ? 'step2' : 'step', p.state === 'sprint' || p.onWall ? 1 : 0.65); if (p.state === 'sprint') this.fx.puff(this.feet()); break;
      case 'attach': cue('attach'); D.feat('attach'); break; case 'transfer': D.feat('transfer'); break; case 'release': cue('release'); D.feat('release'); break; case 'boost': cue('boost'); D.feat('boost'); break;
      case 'sling': cue('boost'); cue('jump', 0.8); this.fx.dust(this.feet(), 0.8, 1.8); this.rig.impulse(0.4 + 0.4 * (e.power ?? 0)); break;
      case 'zip': cue('zip'); D.feat('zip'); break; case 'jump': cue('jump', (e.power ?? 1) - 0.6); D.feat('jump'); if ((e.power ?? 1) > 1.25) { D.feat('charged'); this.fx.dust(this.feet(), 0.4); } break; case 'wall': cue('wall'); D.feat('wall'); break; case 'walljump': cue('walljump'); D.feat('walljump'); break;
      case 'vault': cue('vault'); break; case 'glide': cue('glide'); D.feat('glide'); break; case 'perch': cue('wall', 0.6); D.feat('perch'); break; case 'trick': cue('trick'); D.feat('trick'); break; case 'dive': D.feat('dive'); break;
      case 'noanchor': cue('deny'); this.onNotice?.({ kind: 'deny', text: 'No anchor in reach' }); break; case 'denied': cue('deny'); break; case 'splash': cue('splash'); this.fx.splash(p.pos); break;
      case 'hurt': cue('hurt'); this.hurt = 1; this.rig.impulse(0.55); break; case 'down': this.onNotice?.({ kind: 'toast', text: 'You went down' }); D.onDown(); break; case 'recover': this.fade = 1; break;
    }
    for (const e of this.combat.events.splice(0)) switch (e.type) {
      case 'swing': cue('whoosh'); break; case 'dodge': cue('dodge'); D.feat('dodge'); break; case 'perfect': cue('perfect'); this.onNotice?.({ kind: 'toast', text: 'Perfect dodge' }); break;
      case 'hit': cue(e.kill ? 'kill' : 'hit', e.power, e.pos); this.startle(e.pos, 0.6); this.fx.sparks(e.pos, e.power); this.rig.impulse(0.15 + e.power * 0.3); D.feat('hit'); break;
      case 'slam': cue('slam', 1, e.pos); this.startle(e.pos, 1); this.fx.dust(e.pos, 1, 2.6); this.rig.impulse(Math.max(0, 0.9 - e.pos.distanceTo(p.pos) * 0.05)); break; case 'shot': cue('shot'); break; case 'windup': cue('windup', 1, e.enemy.pos); break;
      case 'line': cue('attach', 0.7); this.hero.shoot(p, e.at); break;
      case 'webHit': this.cueWeb(e.on === 'enemy' || e.on === 'goal' ? 'hit' : 'stick'); cue('tether', 0.5, e.pos); this.fx.web(e.pos); D.feat('shoot'); break; case 'webMiss': this.cueWeb(e.why === 'none' ? 'miss' : e.why); break;
      case 'tether': cue('tether'); this.hero.shoot(p, this.combat.tether?.to.pos ?? p.pos); D.feat('tether'); break; case 'tetherMiss': cue('deny'); this.onNotice?.({ kind: 'deny', text: 'No target to tether' }); break; case 'capture': cue('capture', 1, e.pos); D.save.stats.captured++; break; case 'defeat': D.feat('defeat'); break;
    }
    for (const e of D.events.splice(0)) { cue(e.type === 'gate' || e.type === 'step' ? 'gate' : e.type === 'wave' || e.type === 'incident' ? 'alert' : e.type === 'fail' || e.type === 'failed' ? 'deny' : e.type === 'offer' ? 'ui' : 'complete'); 
      if (e.type === 'complete' || e.type === 'failed') { this.persist(); this.onAction?.('result'); } else if (e.type === 'offer') this.onAction?.('offer'); else if (e.text) this.onNotice?.({ kind: e.type === 'level' || e.type === 'start' ? 'banner' : 'toast', text: e.text, sub: e.type === 'level' ? 'Level up' : undefined }); }
  }
  private cueWeb(kind: Game['webCue']['kind']) { this.webCue.kind = kind; this.webCue.t = this.time; }
  private feet() { return this.handV.copy(this.player.pos).setY(this.player.pos.y - 0.85).clone(); }
  private cosmetics(dt: number) {
    const p = this.player, c = this.combat, at = c.attack; this.hurt = Math.max(0, this.hurt - dt * 1.6); this.fade = Math.max(0, this.fade - dt * 1.5); const low = p.health < p.maxHealth * 0.3 ? 0.3 + 0.12 * Math.sin(this.time * 6) : 0; this.pipe.grade.uHurt.value = Math.max(this.hurt, low); this.pipe.grade.uFade.value = p.state === 'recover' ? Math.min(1, p.stateTime / 0.35) : this.fade;
    this.hero.guard = c.engaged ? 1 : 0; this.hero.sense = c.sense; this.hero.dodge = c.dodge / 0.32; this.hero.strike = at ? { n: at.def.anim, k: at.t / (at.def.windup + at.def.active + at.def.recover), a: (at.def.windup + at.def.active * 0.4) / (at.def.windup + at.def.active + at.def.recover) } : null;
    if (this.settings.dayCycle) { this.hour = (this.hour + dt / 60) % 24; this.env.set(this.hour, this.env.weather); }
    if ((this.steamCheck -= dt) < 0) { this.steamCheck = 1.5; this.steamAt = [...this.graph.roads.values()].filter((r) => r.cls > 0 && (r.n0 * 31 + r.n1) % 11 === 0).map((r) => ({ x: r.pts[0] * 0.8 + r.pts[r.pts.length - 3] * 0.2, y: r.pts[1], z: r.pts[2] * 0.8 + r.pts[r.pts.length - 1] * 0.2 })).filter((q) => Math.hypot(q.x - p.pos.x, q.z - p.pos.z) < 130).slice(0, 7); } this.fx.steam(this.steamAt, dt);
    this.audio.update({ speed: p.speed, airborne: p.airborne, tension: p.rope?.taut ? p.rope.tension : 0, gliding: p.state === 'glide', rain: shared.uWet.value, height: Math.max(0, p.pos.y - p.groundY), combat: c.engaged, night: shared.uNight.value }, dt);
  }
  /**
   * Holds the frame budget from measured GPU cost. Expensive features go first (they, not pixels, dominate on processor
   * graphics), then resolution. Features only return when settings are applied again, so quality never flickers.
   */
  private scaleResolution(dt: number) {
    const g = this.settings.graphics; if (!g.dynamic || (this.dynT += dt) < 1.5) return; this.dynT = 0; const gpu = this.tele.gpu ?? this.tele.summary().p50 * 0.8; if (!gpu) return;
    this.over = gpu > 14.5 ? this.over + 1 : 0; if (this.over >= 2 && this.tier < MAX_TIER) { this.over = 0; this.tier++; this.tele.gpu = null; this.quality(); this.resize(); return; }
    let k = this.dyn; if (this.over && this.tier === MAX_TIER) k = Math.max(Math.min(1, .6 / g.scale), k - 0.1); else if (gpu < 9 && k < 1) k = Math.min(1, k + 0.1); if (Math.abs(k - this.dyn) > 0.01) { this.dyn = k; this.pipe.scale = g.scale * k; this.resize(); }
  }
  /** Applies the effective graphics: the chosen settings minus whatever the governor has shed. */
  private quality() { const g = this.gfx = degrade(this.settings.graphics, this.tier); this.city.maxCars = Math.round(70 * g.crowd); this.city.maxWalkers = Math.round(190 * g.crowd); this.props.density = g.foliage; this.sun.configure(g.shadows, 420); }
  get integrated() { return isIntegrated(this.gpuName); }
  get resolutionScale() { return this.pipe.scale; }
  render(alpha: number, dt: number) {
    const p = this.player, pos = this.rpos.lerpVectors(p.prev, p.pos, alpha), yaw = p.prevYaw + wrap(p.yaw - p.prevYaw) * alpha; this.rig.update(p, pos, dt, this.settings);
    if (this.menuCam) {
      this.orbit();
      this.pipe.grade.uFocus.value = this.hero.preview(this.rig.cam, this.settings.access.reducedMotion ? 0 : this.time, this.settings.access.reducedMotion ? 1 : dt);
    } else this.hero.update(p, pos, yaw, dt, this.rig.cam);
    this.foes.update(this.combat, alpha, dt, this.rig.cam, this.hero.anim.handPos(this.hero.throwSide, this.handV)); this.objects.update(this.director, alpha, dt, this.rig.cam); this.markers.update(this.rig.photo || this.menuCam ? [] : this.director.markers, this.rig.cam); this.fx.update(dt, this.rig.cam, this.pipe.size.h, this.settings.weather === 'rain', p.vel);
    shared.uTime.value = this.time; shared.uStreet.value = this.store.ground(pos.x, pos.z) ?? shared.uStreet.value; shared.uFocus.value.copy(pos); this.env.bake(this.scene); this.scene.environmentIntensity = this.env.ambient; this.sun.set(shared.uSun.value, this.env.sunColor(this.col), this.env.sunIntensity); this.tiles.shadowRange(pos, 420); this.crowd.update(this.city, alpha, this.rig.cam.position); this.props.update(pos, this.tiles.version, () => this.tiles.near());
    const s = this.settings; this.pipe.grade.uSpeed.value = this.gfx.blur && !s.access.reducedMotion ? Math.max(0, Math.min(1, (p.speed - 24) / 30)) : 0; this.gl.info.reset(); this.tele.beginGpu(); this.pipe.render(this.scene, this.rig.cam, this.env.exposure); this.tele.endGpu();
  }
  dispose() { if (this.disposed) return; this.disposed = true; this.stop(); this.devices.dispose(); this.streamer.dispose(); this.tiles.dispose(); this.props.dispose(); this.crowd.dispose(); this.signs.dispose(); this.foes.dispose(); this.fx.dispose(); this.markers.dispose(); this.objects.dispose(); this.audio.dispose(); this.hero.dispose(); this.pipe.dispose(); this.env.dispose(); this.sun.dispose(); this.tele.dispose(); this.phys.dispose(); this.gl.dispose(); }
}
