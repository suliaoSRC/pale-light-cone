(() => {
  "use strict";

  const data = window.PALE_LIGHT_CONE_DATA;
  const media = window.PLCMedia;
  const attribution = window.PLCVoiceAttribution ?? {};
  const voices = new Map(Object.values(media.voice).map(src => [src.split("?", 1)[0], src]));
  const revisedCaptions = new Map();
  for (const id of Object.keys(attribution.voiceRevisions ?? {})) {
    const clip = media.voice[id];
    const caption = attribution.lines?.[id];
    if (clip && typeof caption === "string") revisedCaptions.set(clip, caption);
  }
  const limits = new Map(data.order.flatMap(id =>
    data.nodes[id].scenes.map(scene => [scene.scene_id, scene.beats.length])));
  const storagePrefix = "plc-anime-";
  const slots = ["slot-1", "slot-2", "slot-3"];
  const saveKeys = ["checkpoint", "quick", ...slots];
  const defaultSettings = { music: .55, voice: .82, effects: .3, motion: true, textSize: 1 };
  const endings = new Set([
    "epilogue", "route-suzhuo-05", "route-qichi-05", "route-zhiwei-05", "side-weiyang-03", "normal-end-02",
    "bad-end-01", "bad-end-02", "bad-end-03", "bad-end-04"
  ]);
  const validState = state => window.PLCStory.cleanSave(data, state);

  function cleanArchive(value) {
    const input = value ?? {};
    const selection = (list, accept) => Array.isArray(list) ? [...new Set(list.filter(accept))] : [];
    const keys = selection(input.keys, key => ["key_i", "key_ii", "key_iii"].includes(key));
    const cgs = selection(input.cgs, key => typeof key === "string" && Object.hasOwn(media.cg, key));
    const unlocked = selection(input.endings, key => endings.has(key));
    const seen = {};
    const entries = {};
    for (const [key, value] of Object.entries(input.seen ?? {})) {
      const [scene, index] = key.split(":");
      if (value === true && /^\d+$/.test(index ?? "") && Number(index) < limits.get(scene)) seen[key] = true;
    }
    for (const [key, candidate] of Object.entries(input.entries ?? {})) {
      const state = validState(candidate);
      if (state?.chapter === key && state.type === "reading") entries[key] = state;
    }
    return { keys, cgs, endings: unlocked, seen, entries };
  }

  function cleanSettings(value) {
    const settings = { ...defaultSettings };
    for (const key of ["music", "voice", "effects"]) {
      if (Number.isFinite(value?.[key])) settings[key] = Math.min(1, Math.max(0, value[key]));
    }
    if (typeof value?.motion === "boolean") settings.motion = value.motion;
    if ([.9, 1, 1.16, 1.32].includes(value?.textSize)) settings.textSize = value.textSize;
    return settings;
  }

  function cleanRecord(value) {
    const state = validState(value?.state);
    if (!state) return null;
    const history = Array.isArray(value.history) ? value.history.slice(-70).filter(row => typeof row?.text === "string").map(row => {
      const clip = typeof row.clip === "string" ? voices.get(row.clip.split("?", 1)[0]) || "" : "";
      return {
        who: typeof row.who === "string" ? row.who.slice(0, 120) : "",
        text: (revisedCaptions.get(clip) ?? row.text).slice(0, 12000),
        clip
      };
    }) : [];
    return { state, history, savedAt: Number.isFinite(value.savedAt) ? value.savedAt : null };
  }

  function replaceStorage(records) {
    const previous = Object.fromEntries(Object.keys(records).map(key => [key, localStorage.getItem(storagePrefix + key)]));
    const written = [];
    try {
      for (const [key, value] of Object.entries(records)) {
        localStorage.setItem(storagePrefix + key, JSON.stringify(value));
        written.push(key);
      }
    } catch (error) {
      for (const key of written) localStorage.removeItem(storagePrefix + key);
      for (const key of written) {
        if (previous[key] !== null) localStorage.setItem(storagePrefix + key, previous[key]);
      }
      throw error;
    }
  }

  window.PLCProgress = { cleanArchive, cleanSettings, cleanRecord, replaceStorage, saveKeys, storagePrefix };
})();
