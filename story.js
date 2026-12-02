(() => {
  "use strict";

  const limits = {
    forensic_integrity: 12,
    forensic_compromise: 5,
    public_resolve: 10,
    trust_qichi: 10,
    trust_suzhuo: 10,
    trust_zhiwei: 10,
    weiyang_sync: 10
  };
  const keyNames = ["key_i", "key_ii", "key_iii"];
  const personalKeys = {
    "route-zhiwei-05": "key_i",
    "route-suzhuo-05": "key_ii",
    "route-qichi-05": "key_iii"
  };
  const evidence = {
    "ch-009": { title: "门封读数与原始时间戳", privateLabel: "先将读数报给站方，暂不双签归档" },
    "ch-014": { title: "孪生游标环的移交程序", privateLabel: "将复核委托给保密局，暂缓交叉签收" }
  };

  function fresh(chapter = "prologue") {
    return { chapter, scene: 0, beat: -1, type: "reading", flags: Object.fromEntries(Object.keys(limits).map(name => [name, 0])),
      sceneImage: "", background: "", speaker: null, cue: null };
  }

  function add(state, counter, amount) {
    if (Object.hasOwn(limits, counter)) {
      state.flags[counter] = Math.max(0, Math.min(limits[counter], (state.flags[counter] || 0) + amount));
    }
  }

  function availableKeys(state, archive) {
    const obtained = state.flags.councilEvidence ? keyNames : [];
    return new Set([...archive.keys, ...obtained]);
  }

  function canBroadcast(state, archive) {
    return availableKeys(state, archive).size === 3 &&
      state.flags.forensic_integrity >= 9 && state.flags.forensic_compromise < 4 && state.flags.public_resolve >= 7;
  }

  function choices(chapter, scene, isFinal, state) {
    const gate = scene.choices || (isFinal && evidence[chapter.id] ? {
      title: evidence[chapter.id].title,
      options: [
        {label: "与同伴双签，保全原件与离线副本", flags: ["forensic_integrity += 1"], target: "next_chapter"},
        {label: evidence[chapter.id].privateLabel, flags: ["forensic_compromise += 2"], target: "next_chapter"}
      ]
    } : null);
    if (!gate) return null;
    return {
      ...gate,
      title: gate.title.replace(/^[【](?:Galgame\s+)?交互[^·]*·\s*|】$/g, ""),
      options: gate.options.filter(option => option.target !== "bad-end-02" || state.flags.forensic_compromise >= 4)
    };
  }

  function cleanSave(data, save) {
    if (typeof save?.chapter !== "string" || !Object.hasOwn(data.nodes, save.chapter) ||
        !Number.isInteger(save.scene) || !Number.isInteger(save.beat)) return null;
    const scene = data.nodes[save.chapter].scenes[save.scene];
    if (!scene || save.beat < -1 || save.beat > scene.beats.length ||
        !["reading", "choice", "ending"].includes(save.type)) return null;
    if (save.type === "choice" && (save.beat !== scene.beats.length ||
        (!scene.choices && !(save.scene === data.nodes[save.chapter].scenes.length - 1 && evidence[save.chapter])))) return null;
    const state = fresh(save.chapter);
    for (const key of ["scene", "beat", "type"]) state[key] = save[key];
    for (const key of ["sceneImage", "background", "speaker"]) {
      if (typeof save[key] === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(save[key])) state[key] = save[key];
    }
    for (const [key, max] of Object.entries(limits)) {
      if (Number.isFinite(save.flags?.[key])) state.flags[key] = Math.max(0, Math.min(max, save.flags[key]));
    }
    for (const key of ["council", "councilEvidence"]) {
      if (save.flags?.[key] === true) state.flags[key] = true;
    }
    return state;
  }

  class Story {
    constructor(data, production, archive) {
      this.data = data;
      this.production = production;
      this.archive = archive;
      this.state = fresh();
      this.undo = [];
    }

    get chapter() { return this.data.nodes[this.state.chapter]; }
    get scene() { return this.chapter.scenes[this.state.scene]; }
    get line() {
      if (this.state.type === "choice" || this.state.type === "ending") return null;
      return this.scene.beats[this.state.beat] || null;
    }
    get gate() { return choices(this.chapter, this.scene, this.state.scene === this.chapter.scenes.length - 1, this.state); }
    get lineKey() {
      return this.scene.scene_id + "_" + String(this.state.beat).padStart(2, "0");
    }

    start(chapter = "prologue") {
      this.state = fresh(chapter);
      this.undo.length = 0;
      return this.advance(false);
    }

    remember() {
      this.undo.push(structuredClone(this.state));
      if (this.undo.length > 250) this.undo.shift();
    }

    back() {
      if (!this.undo.length) return false;
      this.state = this.undo.pop();
      return true;
    }

    transition(target) {
      this.state = { ...fresh(target), flags: this.state.flags };
    }

    choose(index) {
      if (this.state.type !== "choice") return false;
      const option = this.gate.options[index];
      if (!option) return false;
      this.remember();
      for (const effect of option.flags) {
        const match = /^(\w+)\s*([+-])=\s*(\d+)$/.exec(effect);
        if (match) add(this.state, match[1], Number(match[3]) * (match[2] === "-" ? -1 : 1));
      }
      let target = option.target;
      if (this.chapter.id === "ch-050" && target === "next_chapter") this.state.flags.council = true;
      if (this.chapter.id === "ch-086" && target === "next_chapter" && !canBroadcast(this.state, this.archive)) {
        target = "normal-end-01";
      }
      if (target === "next_chapter") this.state.type = "resolved";
      else this.transition(target);
      return this.advance(false);
    }

    restore(save) {
      const state = cleanSave(this.data, save);
      if (!state) return false;
      this.state = state;
      this.undo.length = 0;
      return true;
    }

    advance(remember = true) {
      if (["choice", "ending"].includes(this.state.type)) return null;
      if (remember) this.remember();
      while (true) {
        const state = this.state;
        const beat = this.scene.beats[++state.beat];
        if (beat) {
          const cue = this.production.cues[this.lineKey];
          if (cue?.clearCG?.includes(state.sceneImage)) state.sceneImage = "";
          if (cue?.background) state.background = cue.background;
          if (cue?.cg) this.showCg(cue.cg);
          if (beat.type === "cg") {
            if (!cue?.cg && this.production.cgAliases[beat.cg_id]) this.showCg(this.production.cgAliases[beat.cg_id]);
            continue;
          }
          if (beat.type === "char_show") {
            const speaker = beat.char_id || beat.character_id || beat.id;
            if (speaker && this.data.cast[speaker]) state.speaker = speaker;
            continue;
          }
          if (beat.type === "sfx") {
            state.cue = beat.sfx;
            continue;
          }
          if (["narration", "dialogue", "scene_header", "title_banner"].includes(beat.type)) {
            if (beat.type === "dialogue") state.speaker = beat.speaker_id;
            return beat;
          }
          continue;
        }

        if (state.type !== "resolved" && this.gate) {
          state.type = "choice";
          state.beat = this.scene.beats.length;
          return null;
        }

        if (state.scene + 1 < this.chapter.scenes.length) {
          state.scene += 1;
          state.beat = -1;
          state.type = "reading";
          state.sceneImage = "";
          state.speaker = null;
          state.cue = null;
          continue;
        }

        if (state.chapter === "ch-051" && state.flags.council) {
          state.flags.councilEvidence = true;
          add(state, "public_resolve", 1);
        }
        if (this.chapter.next) {
          this.transition(this.chapter.next);
          continue;
        }

        state.type = "ending";
        state.beat = this.scene.beats.length;
        if (!this.archive.endings.includes(state.chapter)) this.archive.endings.push(state.chapter);
        const key = personalKeys[state.chapter];
        if (key && !this.archive.keys.includes(key)) this.archive.keys.push(key);
        return null;
      }
    }

    showCg(id) {
      this.state.sceneImage = id;
      if (!this.archive.cgs.includes(id)) this.archive.cgs.push(id);
    }
  }

  globalThis.PLCStory = { Story, canBroadcast, availableKeys, cleanSave };
})();
