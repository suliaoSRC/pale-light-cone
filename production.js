(() => {
  "use strict";

  const chapters = window.PALE_LIGHT_CONE_DATA.nodes;
  const cast = window.PALE_LIGHT_CONE_DATA.cast;
  cast.logistics_officer = {name: "后勤军需官", role: "信天翁号", color: "#9bbec5"};
  const attribution = {
    prologue: [
      ["还真是舍得下本钱", "shen_yu"], ["连保密局都亲自派人跟船", "shen_yu"]
    ],
    "ch-001": [
      ["沈重构师，这艘船", "logistics_officer"], ["高比冲聚变快船的质量比", "logistics_officer"],
      ["船上标准法医库", "logistics_officer"], ["电子读数精度", "logistics_officer"],
      ["把两套冗余制式靴", "logistics_officer"], ["签字。顺便祈祷", "logistics_officer"],
      ["毕竟只是一具身份不明的追加遗体", "ye_zhiwei"], ["两位先停一下手里的活", "lin_qichi"],
      ["船坞外网通道将在四十分钟后", "lin_qichi"]
    ],
    "ch-002": [
      ["还有三天抵站", "shen_yu"], ["既然闲着也是闲着", "ye_zhiwei"],
      ["二十分钟后辅助散热翼要做", "ye_zhiwei"]
    ]
  };
  for (const [chapter, corrections] of Object.entries(attribution)) {
    for (const scene of chapters[chapter].scenes) {
      for (const line of scene.beats) {
        if (line.type !== "dialogue") continue;
        const id = corrections.find(([start]) => line.text.startsWith(start))?.[1];
        if (id) Object.assign(line, {speaker_id: id, speaker_name: cast[id].name});
      }
    }
  }

  const voice = window.PLCVoiceAttribution || {};
  Object.assign(cast, voice.cast);
  for (const chapter of Object.values(chapters)) {
    for (const scene of chapter.scenes) {
      for (const [index, line] of scene.beats.entries()) {
        if (line.type !== "dialogue") continue;
        const id = scene.scene_id + "_" + String(index).padStart(2, "0");
        const speaker = voice.speakers?.[id];
        if (speaker && cast[speaker]) Object.assign(line, {speaker_id: speaker, speaker_name: cast[speaker].name});
        if (voice.lines?.[id]) line.text = voice.lines[id];
        if (voice.soundEffects?.[id]) line.speaker_name = "敲击声";
      }
    }
  }

  const direction = window.PLCArtDirection || {};
  const descriptions = {
    prologue: "主控阵列的蓝光",
    "ch-001": "管廊里的第三十七具遗体",
    "ch-002": "一盏灯下的纸质星历",
    "ch-003": "静海隔离玻璃",
    "ch-004": "泊入零重力",
    "ch-005": "封站四年的寒潮九号",
    "ch-006": "碱石灰滤罐的增重",
    "ch-007": "泵房里的手绘暗道",
    "ch-008": "应急灯照进测绘校准室",
    "ch-009": "气闸门封上的深霜",
    ...direction.descriptions
  };
  const cgAliases = {"CG-01": "prologue", "CG-02": "ch-001", "CG-03": "ch-002", "CG-04": "ch-003", "CG-05": "ch-007", "CG-06": "ch-009"};
  const sceneOverrides = {
    prologue_sc01: "pendulum-control",
    prologue_sc02: "luna-quarters",
    "ch-001_sc01": "albatross-cabin",
    "ch-002_sc01": "albatross-cabin",
    "ch-002_sc02": "albatross-cabin",
    "ch-003_sc01": "luna-b4",
    "ch-005_sc01": "coldtide-dock",
    "ch-007_sc01": "coldtide-pump"
  };
  const bgAliases = {
    BG_SHIP_CORRIDOR: "albatross-cabin",
    BG_COLDTIDE_STATION: "coldtide-annulus",
    BG_LUNA_TRANQUILITY: "luna-b4",
    BG_PENDULUM_9: "pendulum-control",
    BG_TITAN_XUANBING: "titan-port",
    BG_CASSINI_RING: "cassini-atrium",
    BG_CLOUD_CITY: "cloud-court"
  };
  const cues = {
    "ch-004_sc01_00": {cg: "ch-004"},
    "ch-005_sc01_00": {cg: "ch-005"},
    "ch-006_sc01_41": {cg: "ch-006"},
    "ch-008_sc01_17": {cg: "ch-008"},
    ...direction.cues
  };

  function wardrobe(chapter, scene, speaker, beat) {
    const selected = direction.outfits?.[scene.scene_id]?.findLast(cut => cut.who === speaker && cut.from <= beat);
    if (selected) return selected.asset;
    if (speaker === "xia_weiyang" && (chapter === "ch-074" || chapter === "ch-075")) return "xia-medical";
    if (speaker === "gu_changfeng" && (chapter === "ch-072" || chapter.startsWith("side-weiyang-"))) return "gu-field";
    if (chapter === "ch-076" && (scene.scene_id.endsWith("02") && beat >= 18 || /_sc0[34]$/.test(scene.scene_id))) {
      if (speaker === "su_zhuo") return "su-eva";
      if (speaker === "shen_yu") return "shen-eva";
    }
    return null;
  }

  globalThis.PLCProduction = {descriptions, cgAliases, sceneOverrides, bgAliases, cues, wardrobe,
    chapterBackgrounds: direction.chapterBackgrounds || {}};
})();
