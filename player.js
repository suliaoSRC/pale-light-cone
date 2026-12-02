(() => {
  "use strict";

  const data = window.PALE_LIGHT_CONE_DATA;
  const production = window.PLCProduction;
  const media = window.PLCMedia || {};
  const $ = id => document.getElementById(id);
  const storage = {
    get(key, fallback) {
      try { return JSON.parse(localStorage.getItem("plc-anime-" + key)) ?? fallback; }
      catch { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem("plc-anime-" + key, JSON.stringify(value)); return true; }
      catch { return false; }
    }
  };
  const archive = storage.get("archive", { keys: [], cgs: [], endings: [], seen: {} });
  const story = new window.PLCStory.Story(data, production, archive);
  const settings = storage.get("settings", { music: .55, voice: .82, effects: .3 });
  const history = [];
  const bgm = new Audio();
  const voice = new Audio();
  const sfx = new Audio();
  let audioAllowed = false;
  let playing = false;
  let autoMode = "";
  let timer = 0;
  let noticeTimer = 0;
  let checkpointTimer = 0;
  let lockedPanel = false;
  let soundContext;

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

  function pane(heading, items, locked = false) {
    lockedPanel = locked;
    $("panel-title").textContent = heading;
    $("panel-body").replaceChildren(...items);
    $("close-panel").hidden = locked;
    if (!$("panel").open) $("panel").showModal();
  }

  function closePane(force = false) {
    if (lockedPanel && !force) return;
    lockedPanel = false;
    if ($("panel").open) $("panel").close();
  }

  function shelf() {
    setAuto("");
    const items = [];
    for (const id of archive.cgs) {
      const src = resolveMedia("cg", id);
      if (!src) continue;
      const label = production.descriptions[id] || data.nodes[id]?.title || id;
      items.push(button(label, () => {
        const picture = new Image();
        picture.src = src;
        picture.alt = label;
        pane(label, [picture, button("返回鉴赏", shelf)]);
      }));
    }
    for (const id of archive.endings) {
      const title = endingTitles[id] || data.nodes[id]?.title;
      items.push(button(title, () => start(id)));
    }
    pane("鉴赏", items.length ? items : [paragraph("读过的 CG 和结局会收录在这里。")]);
  }

  const endingTitles = {
    epilogue: "三基线光锥闭合与斜交磁屏", "route-suzhuo-05": "克拉肯海地下磁屏试验网",
    "route-qichi-05": "流放观测站的纸质星历", "route-zhiwei-05": "荒原观测站与带伤守望",
    "side-weiyang-03": "3.900 年孤光与确定性日志", "normal-end-02": "灰霜配给协定",
    "bad-end-01": "绝对零度沉默", "bad-end-02": "第38号签字人",
    "bad-end-03": "沉入氮海的黑匣子", "bad-end-04": "光锥死角"
  };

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

  function showSlots() {
    const items = [];
    for (let i = 1; i <= 3; i++) {
      const row = document.createElement("div");
      row.className = "slot";
      const record = storage.get("slot-" + i, null);
      row.append(paragraph(record ? data.nodes[record.state.chapter]?.title || "旧存档" : "空白存档 " + i));
      row.append(button("保存", () => {
        if (storage.set("slot-" + i, snapshot())) { notice("已保存"); showSlots(); }
        else notice("浏览器无法保存，请检查本地存储设置。");
      }, !playing));
      row.append(button("读取", () => restore(record), !record));
      items.push(row);
    }
    pane("存读档", items);
  }

  function showSettings() {
    const items = [["music", "配乐"], ["voice", "对白"], ["effects", "音效"]].map(([key, title]) => {
      const label = document.createElement("label");
      const word = document.createElement("span");
      word.textContent = title;
      const input = document.createElement("input");
      input.type = "range";
      input.min = 0;
      input.max = 1;
      input.step = .05;
      input.value = settings[key];
      input.addEventListener("input", () => {
        settings[key] = Number(input.value);
        storage.set("settings", settings);
        applyVolume();
        if (key === "music" && playing) setSound(bgm, resolveMedia("bgm", story.scene.bgm_id), settings.music);
      });
      label.append(word, input);
      return label;
    });
    pane("声音设置", items);
  }

  function mainMenu() {
    pane("菜单", [
      button("继续阅读", () => closePane()),
      button("存读档", showSlots),
      button("鉴赏", shelf),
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
    $("continue").hidden = !storage.get("checkpoint", null);
    image("title-image", resolveMedia("cg", "prologue") || resolveMedia("bg", "pendulum-control"));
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
    return {state: story.state, history: history.slice(-70)};
  }

  function restore(record) {
    if (!record || !story.restore(record.state)) { notice("无法读取这份存档。"); return; }
    audioAllowed = true;
    history.splice(0, history.length, ...(record.history || []));
    beginPlay();
    render(false);
  }

  function beginPlay() {
    closePane(true);
    playing = true;
    $("title").hidden = true;
    $("play").hidden = false;
    setAuto("");
  }

  function advance() {
    if (!playing || $("panel").open || story.state.type !== "reading") return;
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

  function render(record) {
    const state = story.state;
    const line = story.line;
    const cg = resolveMedia("cg", state.sceneImage);
    const scene = story.scene;
    $("scene").classList.toggle("cg", Boolean(cg));
    image("scene", cg || resolveMedia("bg", currentBackground()));
    const character = line?.speaker_id && data.cast[line.speaker_id];
    const stageSpeaker = line?.speaker_id || state.speaker;
    const outfit = production.wardrobe(story.chapter.id, scene, stageSpeaker, state.beat);
    const sprite = resolveMedia("sprite", outfit) || resolveMedia("sprite", stageSpeaker);
    const portrait = resolveMedia("portrait", stageSpeaker);
    $("actor").classList.toggle("portrait", !sprite);
    $("actor").hidden = Boolean(cg) || !(sprite || portrait);
    if (sprite || portrait) $("actor").setAttribute("src", sprite || portrait);
    $("chapter-title").textContent = nice(story.chapter.title);
    $("scene-title").textContent = nice(scene.subtitle.includes("视") ? scene.subtitle : story.chapter.location);
    $("speaker").textContent = line?.speaker_name || character?.name || (line?.type === "narration" ? "旁白" : "");
    $("speaker").style.setProperty("--active-speaker", character?.color || "#a6d9ff");
    $("text").textContent = nice(line?.text);
    $("text").scrollTop = 0;
    $("next").disabled = state.type !== "reading";
    $("back").disabled = !story.undo.length;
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

    if (state.type === "choice") {
      setAuto("");
      const gate = story.gate;
      const options = gate.options.map((option, index) => button(nice(option.label), () => {
        closePane(true);
        story.choose(index);
        render(true);
      }));
      options.push(button("回到上一句", back, !story.undo.length));
      pane(gate.title, options, true);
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
  $("continue").onclick = () => restore(storage.get("checkpoint", null));
  $("title-gallery").onclick = shelf;
  $("main-menu").onclick = mainMenu;
  $("next").onclick = advance;
  $("stage-input").onclick = advance;
  $("back").onclick = back;
  $("history").onclick = showHistory;
  $("slots").onclick = showSlots;
  $("close-panel").onclick = () => closePane();
  $("panel").addEventListener("cancel", event => { if (lockedPanel) event.preventDefault(); });
  $("panel").addEventListener("close", schedule);
  $("auto").onclick = () => setAuto(autoMode === "auto" ? "" : "auto");
  $("skip").onclick = () => setAuto(autoMode === "skip" ? "" : "skip");
  $("replay").onclick = () => setSound(voice, resolveMedia("voice", story.lineKey), settings.voice, true);
  document.querySelectorAll(".open-settings").forEach(b => { b.onclick = showSettings; });
  window.addEventListener("pagehide", saveProgress);
  document.addEventListener("keydown", event => {
    if (event.repeat || $("panel").open || event.target.closest("button,input")) return;
    if (event.code === "Space" || event.code === "ArrowRight" || event.code === "Enter") {
      event.preventDefault();
      advance();
    } else if (event.code === "ArrowLeft") back();
  });

  showTitle();
})();
