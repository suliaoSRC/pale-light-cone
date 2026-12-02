(() => {
  "use strict";

  const data = window.PALE_LIGHT_CONE_DATA;
  const production = window.PLCProduction;
  const media = window.PLCMedia || {};
  const progress = window.PLCProgress;
  const $ = id => document.getElementById(id);
  const storage = {
    get(key, fallback) {
      try { return JSON.parse(localStorage.getItem(progress.storagePrefix + key)) ?? fallback; }
      catch { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(progress.storagePrefix + key, JSON.stringify(value)); return true; }
      catch { return false; }
    }
  };
  const archive = progress.cleanArchive(storage.get("archive", null));
  const story = new window.PLCStory.Story(data, production, archive);
  const settings = progress.cleanSettings(storage.get("settings", null));
  const history = [];
  const bgm = new Audio();
  const voice = new Audio();
  const sfx = new Audio();
  const musicPreview = new Audio();
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let audioAllowed = false;
  let playing = false;
  let autoMode = "";
  let timer = 0;
  let noticeTimer = 0;
  let checkpointTimer = 0;
  let lockedPanel = false;
  let soundContext;
  let galleryTab = "cg";
  let galleryPage = 0;
  let galleryShowAll = !archive.cgs.length;
  let panelOrigin;
  let motionKey = "";
  let cameraMotion;
  let lightMotion;

  bgm.loop = true;
  bgm.preload = "none";
  voice.preload = "none";
  sfx.preload = "none";

  function resolveMedia(group, id) {
    return id ? media[group]?.[id] || "" : "";
  }

  function image(target, path) {
    const el = $(target);
    if (el.dataset.path === path) return;
    el.dataset.path = path;
    el.style.setProperty("--art", path ? "url(" + JSON.stringify(path) + ")" : "none");
    el.classList.toggle("has-art", Boolean(path));
  }

  function button(label, action, disabled = false) {
    const element = document.createElement("button");
    element.type = "button";
    element.textContent = label;
    element.disabled = disabled;
    element.addEventListener("click", action);
    return element;
  }

  function paragraph(text) {
    const el = document.createElement("p");
    el.textContent = text;
    return el;
  }

  function group(className, items = [], tag = "div") {
    const el = document.createElement(tag);
    el.className = className;
    el.append(...items);
    return el;
  }

  function nice(text) {
    return String(text ?? "").replace(/\*\*|__|\x60/g, "");
  }

  function notice(text) {
    clearTimeout(noticeTimer);
    $("status").textContent = text;
    $("status").hidden = false;
    noticeTimer = setTimeout(() => { $("status").hidden = true; }, 2400);
  }

  function setSound(track, path, volume, replay = false) {
    track.volume = Math.min(1, Math.max(0, volume));
    if (!path) { track.pause(); track.removeAttribute("src"); return; }
    if (track.dataset.path !== path || !track.getAttribute("src")) {
      track.dataset.path = path;
      track.src = path;
    } else if (replay) {
      track.currentTime = 0;
    }
    if (audioAllowed && volume > 0) track.play().catch(() => {});
    else track.pause();
  }

  function applyVolume() {
    bgm.volume = settings.music * (voice.paused || settings.voice === 0 ? 1 : .32);
    voice.volume = settings.voice;
    sfx.volume = settings.effects;
  }
  voice.addEventListener("play", applyVolume);
  voice.addEventListener("pause", applyVolume);
  voice.addEventListener("ended", () => { applyVolume(); schedule(); });

  function playEffect(cue) {
    if (!cue || !audioAllowed || !settings.effects) return;
    const clip = resolveMedia("sfx", cue);
    if (clip) { setSound(sfx, clip, settings.effects, true); return; }
    const freqs = {sfx_warning_alarm: 420, sfx_caliper_snap: 980, sfx_sgl_photon_beam: 585,
      sfx_plasma_arc_weld: 95, sfx_bulkhead_lock: 72, sfx_cryo_hfe135_hiss: 168, sfx_cryo_heartbeat_4bpm: 52};
    const hz = freqs[cue];
    if (!hz || !window.AudioContext) return;
    soundContext ||= new AudioContext();
    if (soundContext.state === "suspended") soundContext.resume().catch(() => {});
    const cueNode = soundContext.createOscillator();
    const gain = soundContext.createGain();
    const now = soundContext.currentTime;
    cueNode.type = cue === "sfx_caliper_snap" ? "triangle" : "sine";
    cueNode.frequency.setValueAtTime(hz, now);
    cueNode.frequency.exponentialRampToValueAtTime(hz * .65, now + .16);
    gain.gain.setValueAtTime(.07 * settings.effects, now);
    gain.gain.exponentialRampToValueAtTime(.0005, now + .22);
    cueNode.connect(gain);
    gain.connect(soundContext.destination);
    cueNode.start();
    cueNode.stop(now + .23);
  }

  function stopPreview(resume = true) {
    const active = !!musicPreview.getAttribute("src");
    setSound(musicPreview, "", 0);
    if (active && resume && playing) setSound(bgm, resolveMedia("bgm", story.scene.bgm_id), settings.music);
  }

  function pane(heading, items, locked = false, kind = "") {
    const panel = $("panel");
    if (!panel.open) panelOrigin = document.activeElement;
    if (kind !== "archive" || galleryTab !== "music") stopPreview();
    lockedPanel = locked;
    $("panel-title").textContent = heading;
    $("panel-body").replaceChildren(...items);
    $("close-panel").hidden = locked;
    panel.dataset.kind = kind;
    panel.scrollTop = 0;
    if (!panel.open) panel.showModal();
    if (locked) $("panel-body").querySelector("button:not(:disabled)")?.focus();
  }

  function closePane(force = false) {
    if (lockedPanel && !force) return;
    lockedPanel = false;
    if ($("panel").open) $("panel").close();
  }

  const endingTitles = {
    epilogue: "三基线光锥闭合与斜交磁屏", "route-suzhuo-05": "克拉肯海地下磁屏试验网",
    "route-qichi-05": "流放观测站的纸质星历", "route-zhiwei-05": "荒原观测站与带伤守望",
    "side-weiyang-03": "3.900 年孤光与确定性日志", "normal-end-02": "灰霜配给协定",
    "bad-end-01": "绝对零度沉默", "bad-end-02": "第38号签字人",
    "bad-end-03": "沉入氮海的黑匣子", "bad-end-04": "光锥死角"
  };
  const album = {
    bgm_deep_space_transit: "深空航程", bgm_coldtide_vacuum: "寒潮九号", bgm_quiet_cryo_lab: "低温实验室",
    bgm_cryo_breach_siege: "冷媒泄漏", bgm_white_frost_bureau: "白霜保密局", bgm_titan_methane_sea: "泰坦甲烷海",
    bgm_lightcone_tribunal: "光锥公诉", bgm_einstein_blue_echo: "爱因斯坦环回声", bgm_pale_horizon_coda: "苍白地平线"
  };

  function imageArchive() {
    const positions = new Map(data.order.map((id,index) => [id,index]));
    const order = id => positions.get(id) ?? positions.get(id.replace(/-[a-z]+$/, "")) ?? data.order.length;
    const all = Object.keys(media.cg).sort((a, b) => {
      return order(a) - order(b) || a.localeCompare(b);
    });
    const visible = galleryShowAll ? all : all.filter(id => archive.cgs.includes(id));
    const pages = Math.max(1, Math.ceil(visible.length / 24));
    galleryPage = Math.min(galleryPage, pages - 1);
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.checked = galleryShowAll;
    toggle.onchange = () => { galleryShowAll = toggle.checked; galleryPage = 0; shelf(); };
    const stats = paragraph("已解锁 " + archive.cgs.length + " / " + all.length);
    stats.className = "archive-summary";
    const tools = group("gallery-controls", [stats, group("", [toggle, "显示未解锁"], "label")]);
    const tiles = visible.slice(galleryPage * 24, (galleryPage + 1) * 24).map(id => {
      const unlocked = archive.cgs.includes(id);
      const label = unlocked ? nice(production.descriptions[id] || data.nodes[id]?.title || id) : "未解锁";
      const tile = button("", () => {
        const picture = new Image();
        picture.src = media.cg[id];
        picture.alt = label;
        pane(label, [picture, button("返回插画", shelf)], false, "image");
      }, !unlocked);
      tile.className = "gallery-card";
      const visual = unlocked ? new Image() : group("locked-art", ["◇"], "span");
      if (unlocked) { visual.src = media.cg[id]; visual.alt = ""; visual.loading = "lazy"; }
      tile.append(visual, group("", [label], "span"));
      return tile;
    });
    const items = [tools, tiles.length ? group("gallery-grid", tiles) : paragraph("读到的插画会显示在这里。")];
    if (pages > 1) items.push(group("slot-tools", [
      button("上一页", () => { galleryPage--; shelf(); }, galleryPage === 0),
      group("archive-summary", [(galleryPage + 1) + " / " + pages], "span"),
      button("下一页", () => { galleryPage++; shelf(); }, galleryPage === pages - 1)
    ]));
    return items;
  }

  function routeArchive() {
    const groups = [
      ["第一卷", id => id === "prologue" || /^ch-0(0[1-9]|[12]\d|3[01])$/.test(id)],
      ["第二卷", id => /^ch-0(3[2-9]|[45]\d|6[0-3])$/.test(id)],
      ["第三卷", id => id === "epilogue" || /^ch-0(6[4-9]|[789]\d)$/.test(id)],
      ["林栖迟线", id => id.startsWith("route-qichi")],
      ["苏灼线", id => id.startsWith("route-suzhuo")],
      ["叶知微线", id => id.startsWith("route-zhiwei")],
      ["夏未央外传", id => id.startsWith("side-weiyang")],
      ["分歧结局", id => /^(bad|normal)-end/.test(id)]
    ];
    const seenScenes = new Set(Object.keys(archive.seen).map(key => key.split(":")[0]));
    const visited = id => archive.entries[id] || data.nodes[id].scenes.some(scene => seenScenes.has(scene.scene_id));
    return group("route-grid", groups.map(([title, filter]) => {
      const ids = data.order.filter(filter);
      const complete = ids.filter(visited).length;
      const meter = document.createElement("progress");
      meter.max = ids.length;
      meter.value = complete;
      meter.setAttribute("aria-label", title + "已到达章节");
      const markers = ids.map(id => {
        const saved = archive.entries[id];
        const number = id === "prologue" ? "序" : id === "epilogue" ? "终" : id.split("-").at(-1);
        const tile = button(number, () => restore({state:saved, history:[]}), !saved);
        tile.title = saved ? nice(data.nodes[id].title) : visited(id) ? "旧版已有阅读记录，再次到达后可回看" : "尚未到达";
        tile.setAttribute("aria-label", title + " " + number + " " + tile.title);
        return tile;
      });
      return group("route-card", [group("", [title], "h3"), group("archive-summary", [complete + " / " + ids.length + " 已到达"], "p"),
        meter, group("route-markers", markers)], "section");
    }));
  }

  function shelf() {
    setAuto("");
    const navigation = group("gallery-tabs", Object.entries({cg:"插画",route:"世界线",ending:"结局",music:"原声"}).map(([key, name]) => {
      const tab = button(name, () => { galleryTab = key; shelf(); });
      tab.setAttribute("aria-pressed", String(galleryTab === key));
      return tab;
    }), "nav");
    let items;
    if (galleryTab === "cg") items = imageArchive();
    else if (galleryTab === "route") items = [routeArchive()];
    else if (galleryTab === "ending") items = [
      group("archive-summary", ["已解锁 " + archive.endings.length + " / " + Object.keys(endingTitles).length], "p"),
      ...Object.keys(endingTitles).map(id => button(archive.endings.includes(id) ? endingTitles[id] : "未解锁", () => start(id), !archive.endings.includes(id)))
    ];
    else {
      items = Object.entries(album).filter(([id]) => media.bgm[id]).map(([id, name]) => {
        const active = musicPreview.getAttribute("src") && musicPreview.dataset.path === media.bgm[id] && !musicPreview.ended;
        return group("music-row", [group("", [name], "span"), button(active ? "停止" : "试听", () => {
          if (active) stopPreview();
          else {
            audioAllowed = true;
            bgm.pause();
            voice.pause();
            setSound(musicPreview, media.bgm[id], Math.max(.1, settings.music), true);
          }
          shelf();
        })]);
      });
    }
    pane("调查档案", [navigation, ...items], false, "archive");
  }

  function showHistory() {
    const items = history.slice(-70).reverse().map(({who, text, clip}) => {
      const row = document.createElement("div");
      row.className = "history-line";
      const msg = paragraph((who ? who + "　" : "") + text);
      row.append(msg);
      if (clip) row.append(button("重听", () => {
        audioAllowed = true;
        setSound(voice, clip, settings.voice, true);
      }));
      return row;
    });
    pane("回看", items.length ? items : [paragraph("暂无对白和旁白记录。")]);
  }

  function getSave(key) {
    return progress.cleanRecord(storage.get(key, null));
  }

  function exportSaves() {
    saveProgress();
    const records = Object.fromEntries(progress.saveKeys.map(key => [key, getSave(key)]));
    const payload = { game: "pale-light-cone", version: 1, archive, settings, records };
    const blob = new Blob([JSON.stringify(payload)], {type:"application/json"});
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "PaleLightCone-save.json";
    document.body.append(link);
    link.click();
    setTimeout(() => { URL.revokeObjectURL(link.href); link.remove(); }, 3000);
  }

  async function importSaves(file) {
    if (!file) return;
    try {
      if (file.size > 3 * 1024 * 1024) throw new Error();
      const bundle = JSON.parse(await file.text());
      if (bundle?.game !== "pale-light-cone" || bundle.version !== 1 || !bundle.records) throw new Error();
      const imported = {archive:progress.cleanArchive(bundle.archive), settings:progress.cleanSettings(bundle.settings)};
      for (const key of progress.saveKeys) {
        imported[key] = progress.cleanRecord(bundle.records[key]);
        if (bundle.records[key] && !imported[key]) throw new Error();
      }
      const apply = () => {
        clearTimeout(checkpointTimer);
        progress.replaceStorage(imported);
        Object.assign(archive, imported.archive);
        Object.assign(settings, imported.settings);
        playing = false;
        updateReader();
        showTitle();
        notice("已导入存档");
      };
      pane("导入存档", [
        paragraph("导入会替换本设备上的存档、记录和阅读设置。"),
        button("替换并导入", () => { try { apply(); } catch { notice("无法写入存档。"); } }),
        button("返回存读档", showSlots)
      ]);
    } catch {
      notice("这份存档无法导入。");
    }
  }

  function showSlots() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.hidden = true;
    input.onchange = () => importSaves(input.files[0]);
    const items = [["quick","快速存档"], ["slot-1","存档 1"], ["slot-2","存档 2"], ["slot-3","存档 3"]].map(([key, name]) => {
      const record = getSave(key);
      const chapter = record && data.nodes[record.state.chapter];
      const thumbnail = record && (resolveMedia("cg", record.state.sceneImage) ||
        resolveMedia("bg", record.state.background || production.chapterBackgrounds[chapter.id]));
      const picture = thumbnail ? new Image() : null;
      if (picture) { picture.src = thumbnail; picture.alt = ""; }
      const date = record?.savedAt ? new Date(record.savedAt).toLocaleString("zh-CN") : "";
      const copy = group("save-copy", [group("", [name], "strong"),
        group("", [chapter ? [nice(chapter.title), date].filter(Boolean).join(" · ") : "空白"], "small")]);
      return group("slot", [...(picture ? [picture] : []), copy, button("保存", () => {
        if (writeSave(key)) showSlots();
      }, !playing), button("读取", () => restore(record), !record)]);
    });
    const checkpoint = getSave("checkpoint");
    pane("存读档", [
      ...(checkpoint && !playing ? [button("读取自动存档", () => restore(checkpoint))] : []),
      ...items, group("slot-tools", [button("导出备份", exportSaves), button("导入备份", () => input.click()), input])
    ]);
  }

  function showSettings() {
    const items = [["music", "配乐"], ["voice", "对白"], ["effects", "音效"]].map(([key, title]) => {
      const input = document.createElement("input");
      input.type = "range";
      input.min = 0;
      input.max = 1;
      input.step = .05;
      input.value = settings[key];
      const percent = group("", [Math.round(settings[key] * 100) + "%"], "small");
      input.id = "setting-" + key;
      const label = group("", [title], "label");
      label.htmlFor = input.id;
      input.addEventListener("input", () => {
        settings[key] = Number(input.value);
        percent.textContent = Math.round(settings[key] * 100) + "%";
        storage.set("settings", settings);
        applyVolume();
        if (key === "music" && playing) setSound(bgm, resolveMedia("bgm", story.scene.bgm_id), settings.music);
        if (key === "voice" && !settings.voice) { voice.pause(); schedule(); }
      });
      return group("setting-row", [label, input, percent]);
    });
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.id = "setting-motion";
    toggle.checked = settings.motion;
    toggle.onchange = () => {
      settings.motion = toggle.checked;
      storage.set("settings", settings);
      updateReader();
    };
    const motion = group("", ["画面动态"], "label");
    motion.htmlFor = toggle.id;
    const select = document.createElement("select");
    select.id = "setting-text-size";
    for (const [scale, label] of [[.9,"小"],[1,"标准"],[1.16,"大"],[1.32,"特大"]])
      select.add(new Option(label, scale, false, scale === settings.textSize));
    select.onchange = () => {
      settings.textSize = Number(select.value);
      storage.set("settings", settings);
      updateReader();
    };
    const textSize = group("", ["阅读字号"], "label");
    textSize.htmlFor = select.id;
    pane("设置", [...items, group("setting-row", [motion, toggle]), group("setting-row", [textSize, select])]);
  }

  function mainMenu() {
    pane("菜单", [
      button("继续阅读", () => closePane()),
      button("存读档", showSlots),
      button("调查档案", shelf),
      ...("requestFullscreen" in document.documentElement ? [button(document.fullscreenElement ? "退出全屏" : "进入全屏", fullscreen)] : []),
      button("回到标题", showTitle)
    ]);
  }

  function showTitle() {
    saveProgress();
    setAuto("");
    closePane(true);
    playing = false;
    $("title").hidden = false;
    $("play").hidden = true;
    const saved = getSave("checkpoint");
    $("continue").hidden = !saved;
    $("title").classList.toggle("has-save", !!saved);
    $("title-progress").hidden = !saved;
    $("title-progress").textContent = saved ? nice(data.nodes[saved.state.chapter].title) : "";
    image("title-image", "ui/cover-1.1.webp");
    syncMotion();
    bgm.pause();
    voice.pause();
    sfx.pause();
  }

  function start(chapter = "prologue") {
    audioAllowed = true;
    history.length = 0;
    beginPlay();
    story.start(chapter);
    render(true);
  }

  function snapshot() {
    return {state: story.state, history: history.slice(-70), savedAt: Date.now()};
  }

  function writeSave(key) {
    if (!playing) return false;
    if (!storage.set(key, snapshot())) { notice("无法保存，请检查本地存储设置。"); return false; }
    storage.set("archive", archive);
    $("quick-load").disabled = !getSave("quick");
    notice(key === "quick" ? "已快速保存" : "已保存");
    return true;
  }

  function restore(record) {
    record = progress.cleanRecord(record);
    if (!record || !story.restore(record.state)) { notice("无法读取这份存档。"); return; }
    audioAllowed = true;
    history.splice(0, history.length, ...(record.history || []));
    beginPlay();
    render(false);
    saveProgress();
  }

  function beginPlay() {
    closePane(true);
    playing = true;
    $("title").hidden = true;
    $("play").hidden = false;
    setClean(false);
    setAuto("");
  }

  function advance() {
    if (!playing || $("panel").open || story.state.type !== "reading") return;
    if ($("play").dataset.clean === "true") { setClean(false); return; }
    audioAllowed = true;
    story.advance();
    render(true);
  }

  function back() {
    if (!playing || !story.back()) return;
    setAuto("");
    closePane(true);
    render(false);
  }

  function setAuto(mode) {
    autoMode = mode;
    $("auto").setAttribute("aria-pressed", String(mode === "auto"));
    $("skip").setAttribute("aria-pressed", String(mode === "skip"));
    schedule();
  }

  function schedule() {
    clearTimeout(timer);
    if (!autoMode || !playing || $("panel").open || story.state.type !== "reading") return;
    if (autoMode === "skip" && !archive.seen[story.scene.scene_id + ":" + (story.state.beat + 1)]) {
      const nextText = story.scene.beats.slice(story.state.beat + 1).findIndex(beat =>
        ["dialogue","narration","title_banner","scene_header"].includes(beat.type));
      if (nextText < 0 || !archive.seen[story.scene.scene_id + ":" + (story.state.beat + 1 + nextText)]) {
        setAuto("");
        return;
      }
    }
    if (autoMode === "auto" && !voice.paused) return;
    timer = setTimeout(advance, autoMode === "skip" ? 85 : Math.max(1250, Math.min(6000, 570 + (story.line?.text.length || 0) * 63)));
  }

  function currentBackground() {
    const sceneID = story.scene.scene_id;
    const afterCorpse = story.chapter.id === "ch-001" && story.state.sceneImage === "ch-001";
    if (afterCorpse) return "coldtide-annulus";
    const desired = story.state.background || production.sceneOverrides[sceneID] || production.chapterBackgrounds[story.chapter.id];
    return resolveMedia("bg", desired) ? desired : production.bgAliases[story.scene.bg_id];
  }

  const cameraCues = {
    prologue: ["signal",1.075], "prologue-moon": ["",1.045], "ch-002": ["",1.065], "ch-005": ["signal",1.06],
    "ch-009": ["signal",1.04], "ch-017-afterburn": ["warning",1.065], "ch-032": ["",1.045],
    "ch-054": ["signal",1.07], "ch-060": ["signal",1.07], "ch-072-glass": ["",1.045],
    "ch-076": ["warning",1.065], "ch-086-hands": ["",1.045], "ch-098": ["signal",1.07],
    epilogue: ["",1.055], "luna-quarters": ["",1.03], "tianqiong-bridge": ["signal",1.035],
    "mars-outpost": ["",1.045], "pendulum-truss": ["signal",1.045]
  };

  function syncMotion() {
    const shot = playing && settings.motion && !reducedMotion.matches ? (story.state.sceneImage || currentBackground()) : "";
    const next = cameraCues[shot] ? shot : "";
    if (motionKey === next) return;
    motionKey = next;
    cameraMotion?.cancel();
    lightMotion?.cancel();
    const overlay = $("scene-effect");
    overlay.removeAttribute("data-light");
    if (!next) return;
    const [light, scale] = cameraCues[next];
    cameraMotion = $("scene").animate([{transform:"scale(1)"}, {transform:"scale(" + scale + ")"}], {
      duration:11500, easing:"ease-in-out", fill:"forwards"
    });
    if (light) {
      overlay.dataset.light = light;
      lightMotion = overlay.animate([{opacity:.18}, {opacity:.84}, {opacity:.23}], {
        duration:light === "warning" ? 5300 : 7200, iterations:Infinity, easing:"ease-in-out"
      });
    }
  }

  function updateReader() {
    document.documentElement.style.setProperty("--text-scale", settings.textSize);
    syncMotion();
  }

  function setClean(hidden) {
    $("play").dataset.clean = String(hidden);
    $("show-interface").hidden = !hidden;
    if (hidden) { setAuto(""); $("show-interface").focus(); }
  }

  async function fullscreen() {
    closePane();
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { notice("当前窗口无法进入全屏。"); }
  }

  function render(record) {
    const state = story.state;
    const line = story.line;
    const cg = resolveMedia("cg", state.sceneImage);
    const scene = story.scene;
    $("scene").classList.toggle("cg", Boolean(cg));
    image("scene", cg || resolveMedia("bg", currentBackground()));
    $("scene").style.setProperty("--focus-x", ["ch-002","ch-009"].includes(state.sceneImage) ? "63%" : "50%");
    syncMotion();
    const character = line?.speaker_id && data.cast[line.speaker_id];
    const stageSpeaker = line?.speaker_id || state.speaker;
    const outfit = production.wardrobe(story.chapter.id, scene, stageSpeaker, state.beat);
    const sprite = resolveMedia("sprite", outfit) || resolveMedia("sprite", stageSpeaker);
    const portrait = resolveMedia("portrait", stageSpeaker);
    $("actor").classList.toggle("portrait", !sprite);
    $("actor").hidden = Boolean(cg) || !(sprite || portrait);
    if (sprite || portrait) $("actor").setAttribute("src", sprite || portrait);
    const labelPortrait = character && resolveMedia("portrait", line.speaker_id);
    $("speaker-portrait").hidden = !labelPortrait;
    if (labelPortrait) $("speaker-portrait").src = labelPortrait;
    $("chapter-title").textContent = nice(story.chapter.title);
    $("scene-title").textContent = nice(scene.subtitle.includes("视") ? scene.subtitle : story.chapter.location);
    $("speaker").textContent = line?.speaker_name || character?.name || (line?.type === "narration" ? "旁白" : "");
    $("speaker").style.setProperty("--active-speaker", character?.color || "#a6d9ff");
    $("text").textContent = nice(line?.text);
    $("text").scrollTop = 0;
    $("next").disabled = state.type !== "reading";
    $("back").disabled = !story.undo.length;
    $("quick-load").disabled = !getSave("quick");
    const clip = line?.type === "dialogue" ? resolveMedia("voice", story.lineKey) : "";
    $("replay").disabled = !clip;
    setSound(voice, record && autoMode !== "skip" ? clip : "", settings.voice, true);
    setSound(bgm, resolveMedia("bgm", scene.bgm_id), settings.music);
    applyVolume();
    if (record && state.cue && autoMode !== "skip") playEffect(state.cue);
    state.cue = null;
    if (record && line) {
      history.push({who: line.speaker_name || character?.name || "", text: nice(line.text), clip});
      if (history.length > 300) history.shift();
      archive.seen[scene.scene_id + ":" + state.beat] = true;
    }
    if (state.type === "reading" && !archive.entries[state.chapter])
      archive.entries[state.chapter] = window.PLCStory.cleanSave(data, state);

    if (state.type === "choice") {
      setAuto("");
      const gate = story.gate;
      const options = gate.options.map((option, index) => button(nice(option.label), () => {
        closePane(true);
        story.choose(index);
        render(true);
      }));
      options.push(button("回到上一句", back, !story.undo.length));
      pane(gate.title, [group("choice-list", options)], true, "choice");
    } else if (state.type === "ending") {
      setAuto("");
      const keyCount = archive.keys.length;
      pane("结局 · " + (endingTitles[state.chapter] || story.chapter.title), [
        paragraph("已归档。继承的个人线密钥 " + keyCount + " / 3"),
        button("回看上一句", back),
        button("回到标题", showTitle)
      ], true);
    }
    if (state.type !== "reading" || state.beat < 1) {
      saveProgress();
    } else {
      clearTimeout(checkpointTimer);
      checkpointTimer = setTimeout(saveProgress, 180);
    }
    schedule();
  }

  function saveProgress() {
    if (!playing) return;
    storage.set("checkpoint", snapshot());
    storage.set("archive", archive);
  }

  $("start").onclick = () => start();
  $("side").onclick = () => start("side-weiyang-01");
  $("continue").onclick = () => restore(getSave("checkpoint"));
  $("title-gallery").onclick = shelf;
  $("title-saves").onclick = showSlots;
  $("main-menu").onclick = mainMenu;
  $("next").onclick = advance;
  $("stage-input").onclick = advance;
  $("back").onclick = back;
  $("history").onclick = showHistory;
  $("slots").onclick = showSlots;
  $("quick-save").onclick = () => writeSave("quick");
  $("quick-load").onclick = () => restore(getSave("quick"));
  $("hide-interface").onclick = () => setClean(true);
  $("show-interface").onclick = () => { setClean(false); $("hide-interface").focus(); };
  $("close-panel").onclick = () => closePane();
  $("panel").addEventListener("cancel", event => { if (lockedPanel) event.preventDefault(); });
  $("panel").addEventListener("close", () => {
    if ($("panel").open) return;
    stopPreview();
    if (panelOrigin?.isConnected && panelOrigin.getClientRects().length) panelOrigin.focus();
    schedule();
  });
  $("auto").onclick = () => setAuto(autoMode === "auto" ? "" : "auto");
  $("skip").onclick = () => setAuto(autoMode === "skip" ? "" : "skip");
  $("replay").onclick = () => setSound(voice, resolveMedia("voice", story.lineKey), settings.voice, true);
  document.querySelectorAll(".open-settings").forEach(b => { b.onclick = showSettings; });
  window.addEventListener("pagehide", saveProgress);
  document.addEventListener("visibilitychange", () => { if (document.hidden) saveProgress(); });
  reducedMotion.addEventListener("change", syncMotion);
  musicPreview.addEventListener("ended", () => {
    stopPreview();
    if ($("panel").open && galleryTab === "music") shelf();
  });
  document.addEventListener("keydown", event => {
    if (event.repeat || $("panel").open) return;
    if (playing && ["F5","F9"].includes(event.code)) {
      event.preventDefault();
      if (event.code === "F5") writeSave("quick");
      else if (getSave("quick")) restore(getSave("quick"));
      return;
    }
    if (playing && event.code === "KeyH" && !event.ctrlKey && !event.metaKey) {
      setClean($("play").dataset.clean !== "true");
      return;
    }
    if (event.target.closest("button,input,select") || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === "Space" || event.code === "ArrowRight" || event.code === "Enter") {
      event.preventDefault();
      advance();
    } else if (event.code === "ArrowLeft") back();
  });

  updateReader();
  showTitle();
})();
