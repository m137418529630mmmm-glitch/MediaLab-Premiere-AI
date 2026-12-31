/**
 * MediaLab AI Studio - ExtendScript Host Engine for Adobe Premiere Pro 2024
 */
var MediaLabPPRO = (function () {
  var TICKS_PER_SECOND = 254016000000;

  function jsonStr(obj) {
    if (typeof JSON !== "undefined" && JSON.stringify) {
      return JSON.stringify(obj);
    }
    // ES3 JSON serializer fallback
    function esc(s) {
      return String(s)
        .replace(/\\/g, "\\\\")
        .replace(/"/g, '\\"')
        .replace(/\n/g, "\\n")
        .replace(/\r/g, "\\r")
        .replace(/\t/g, "\\t");
    }
    if (obj === null || obj === undefined) return "null";
    var t = typeof obj;
    if (t === "number" || t === "boolean") return String(obj);
    if (t === "string") return '"' + esc(obj) + '"';
    if (obj instanceof Array) {
      var a = [];
      for (var i = 0; i < obj.length; i++) a.push(jsonStr(obj[i]));
      return "[" + a.join(",") + "]";
    }
    var parts = [];
    for (var k in obj) {
      if (obj.hasOwnProperty(k)) {
        parts.push('"' + esc(k) + '":' + jsonStr(obj[k]));
      }
    }
    return "{" + parts.join(",") + "}";
  }

  function ok(data) {
    return jsonStr({ ok: true, data: data });
  }

  function fail(msg) {
    return jsonStr({ ok: false, error: String(msg) });
  }

  function ticksToSec(ticks) {
    return Number(ticks) / TICKS_PER_SECOND;
  }

  function secToTicks(sec) {
    return String(Math.round(Number(sec) * TICKS_PER_SECOND));
  }

  
  function ensureVideoTrack(seq, prefIdx) {
    var target = parseInt(prefIdx, 10);
    if (isNaN(target) || target < 0) target = 0;
    try {
      if (target >= seq.videoTracks.numTracks) {
        app.enableQE();
        var qeSeq = qe && qe.project ? qe.project.getActiveSequence() : null;
        if (qeSeq && qeSeq.addTracks) {
          var need = (target + 1) - seq.videoTracks.numTracks;
          if (need > 0 && need <= 10) {
            try { qeSeq.addTracks(need, seq.videoTracks.numTracks, 0, 0, 0); } catch (qeErr1) {}
          }
        }
      }
    } catch (eAdd) {}
    if (target >= seq.videoTracks.numTracks) {
      return Math.max(0, seq.videoTracks.numTracks - 1);
    }
    return target;
  }

  function applySafeTrack(seq, idx) {
    return ensureVideoTrack(seq, idx);
  }

  function findFreeTrackES3(tracks, prefIdx, tSec, estDur) {
    var maxIdx = Math.max(0, tracks.numTracks - 1);
    var startIdx = Math.min(Math.max(0, prefIdx), maxIdx);
    for (var ti = startIdx; ti <= maxIdx; ti++) {
      var tr = tracks[ti];
      if (!tr || (tr.isLocked && tr.isLocked())) continue;
      var busy = false;
      for (var ci = 0; ci < tr.clips.numItems; ci++) {
        var cl = tr.clips[ci];
        var cs = Number(cl.start.seconds), ce = Number(cl.end.seconds);
        if (cs < (tSec + estDur) && ce > tSec) { busy = true; break; }
      }
      if (!busy) return ti;
    }
    throw new Error("لا يوجد تراك متاح في هذا الوقت. اختر تراكاً فارغاً أو أضف تراكاً جديداً.");
  }

  function tryRemoveTransitionObjES3(trObj) {
    if (!trObj) return false;
    var okR = false;
    try { trObj.remove(); okR = true; } catch (eA) {}
    if (okR) return true;
    try { trObj.remove(true); okR = true; } catch (eB) {}
    if (okR) return true;
    try { trObj.remove(false); okR = true; } catch (eC) {}
    if (okR) return true;
    try { trObj.remove(false, false); okR = true; } catch (eD) {}
    return okR;
  }

  function getOrCreateBin(binName) {
    var root = app.project.rootItem;
    for (var i = 0; i < root.children.numItems; i++) {
      var item = root.children[i];
      if (item.type === ProjectItemType.BIN && item.name === binName) {
        return item;
      }
    }
    return root.createBin(binName);
  }

  function getOrCreateSubBin(parentBin, subName) {
    if (!parentBin || !subName) return parentBin;
    for (var i = 0; i < parentBin.children.numItems; i++) {
      var child = parentBin.children[i];
      if (child.type === ProjectItemType.BIN && child.name === subName) {
        return child;
      }
    }
    return parentBin.createBin(subName);
  }

  function detectSubBinNameFromPath(filePath, fallbackSub) {
    var norm = String(filePath || "").replace(/\\/g, "/");
    var lower = norm.toLowerCase();
    // 1) Mirror exact subfolder inside "MediaLab AI Studio/<SubFolder>" on disk
    var m = norm.match(/MediaLab AI Studio\/([^\/]+)\//i);
    if (m && m[1]) {
      var rawFolder = String(m[1]);
      var rl = rawFolder.toLowerCase();
      if (rl === "titles") return "Titles";
      if (rl === "highlights") return "Highlights";
      if (rl === "transitions") return "Transitions";
      if (rl === "phototemplates") return "PhotoTemplates";
      if (rl === "likesubscribe" || rl === "likesub") return "LikeSubscribe";
      if (rl === "srt" || rl === "subtitles" || rl === "captions") return "SRT";
      if (rl === "audio" || rl === "sfx" || rl === "voice" || rl === "music") return "Audio";
      if (rl === "stock" || rl === "media" || rl === "ai images" || rl === "images") return "Media";
      if (rl !== "temp") return rawFolder;
    }
    // 2) Fallback detection by filename prefix or extension
    var parts = lower.split("/");
    var fname = parts.length ? parts[parts.length - 1] : lower;
    if (/\.srt$|\.vtt$|\.ass$/.test(fname)) return "SRT";
    if (/^(hl_|highlight)/.test(fname)) return "Highlights";
    if (/^(gfx_|title_)/.test(fname)) return "Titles";
    if (/^(ml_tr_|tr_|transition)/.test(fname)) return "Transitions";
    if (/^(photo_tpl_|photo_)/.test(fname)) return "PhotoTemplates";
    if (/^(likesub_|subscribe|like_sub)/.test(fname)) return "LikeSubscribe";
    if (/\.(mp3|wav|m4a|aac|ogg|flac)$/.test(fname)) return "Audio";
    return fallbackSub || "Media";
  }

  function getOrCreateMediaLabBinForPath(filePath, fallbackSub) {
    var rootBin = getOrCreateBin("MediaLab AI Studio");
    var subName = detectSubBinNameFromPath(filePath, fallbackSub);
    return getOrCreateSubBin(rootBin, subName);
  }

  function normPathES3(p) {
    return String(p || "").replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
  }

  function findProjectItemByPath(container, targetPath) {
    var normTarget = normPathES3(targetPath);
    var fsTarget = "";
    try { fsTarget = normPathES3(new File(targetPath).fsName); } catch (e0) {}
    for (var i = 0; i < container.children.numItems; i++) {
      var item = container.children[i];
      if (item.type === ProjectItemType.BIN) {
        var found = findProjectItemByPath(item, targetPath);
        if (found) return found;
      } else {
        try {
          var p = item.getMediaPath();
          if (p) {
            var np = normPathES3(p);
            if (np === normTarget || (fsTarget && np === fsTarget)) {
              return item;
            }
          }
        } catch (e) {}
      }
    }
    return null;
  }

  function findProjectItemByName(container, baseName) {
    var want = String(baseName || "").toLowerCase();
    if (!want) return null;
    for (var i = container.children.numItems - 1; i >= 0; i--) {
      var item = container.children[i];
      if (item.type !== ProjectItemType.BIN) {
        var nm = String(item.name || "").toLowerCase();
        if (nm === want || nm.indexOf(want) === 0 || want.indexOf(nm) === 0) {
          return item;
        }
      }
    }
    return null;
  }

  function importAndFindItem(bin, filePath) {
    var existing = findProjectItemByPath(bin, filePath);
    if (existing) return existing;
    var f = new File(filePath);
    var beforeCount = bin.children ? bin.children.numItems : 0;
    var okImp = false;
    try {
      okImp = app.project.importFiles([f.fsName || filePath], true, bin, false);
    } catch (eImp1) {}
    if (!okImp) {
      try { app.project.importFiles([filePath], true, bin, false); } catch (eImp2) {}
    }
    existing = findProjectItemByPath(bin, filePath);
    if (existing) return existing;
    if (f.fsName) {
      existing = findProjectItemByPath(bin, f.fsName);
      if (existing) return existing;
    }
    existing = findProjectItemByName(bin, f.displayName || f.name);
    if (existing) return existing;
    var afterCount = bin.children ? bin.children.numItems : 0;
    if (afterCount > beforeCount) {
      for (var k = afterCount - 1; k >= beforeCount; k--) {
        var cand = bin.children[k];
        if (cand && cand.type !== ProjectItemType.BIN) return cand;
      }
    }
    return null;
  }

  function getProjectDir() {
    if (!app.project || !app.project.path) return "";
    var f = new File(app.project.path);
    return f.parent ? f.parent.fsName : "";
  }

  function getProjectInfo() {
    try {
      if (!app.project) return fail("No active Premiere Pro project.");
      var seq = app.project.activeSequence;
      var info = {
        projectName: app.project.name || "Untitled",
        projectPath: app.project.path || "",
        projectDir: getProjectDir(),
        hasSequence: !!seq,
        sequenceName: seq ? seq.name : "",
        sequenceId: seq ? String(seq.sequenceID || seq.name) : "",
        durationSec: 0,
        playheadSec: 0,
        videoTracks: 0,
        audioTracks: 0,
        selectedClips: []
      };

      if (seq) {
        info.fps = getFps(seq);
        info.sequence = String(seq.sequenceID || seq.name);
        info.videoTracks = seq.videoTracks.numTracks;
        info.audioTracks = seq.audioTracks.numTracks;
        try {
          info.playheadSec = Number(seq.getPlayerPosition().seconds);
        } catch (e) {}
        try {
          info.durationSec = ticksToSec(seq.end);
        } catch (e) {}

        // Collect selected clips on video & audio tracks
        for (var v = 0; v < seq.videoTracks.numTracks; v++) {
          var vt = seq.videoTracks[v];
          for (var c = 0; c < vt.clips.numItems; c++) {
            var clip = vt.clips[c];
            if (clip.isSelected()) {
              var mp = "";
              try { mp = clip.projectItem ? clip.projectItem.getMediaPath() : ""; } catch (e) {}
              info.selectedClips.push({
                type: "video",
                trackIndex: v,
                clipIndex: c,
                name: clip.name,
                startSec: Number(clip.start.seconds),
                endSec: Number(clip.end.seconds),
                inPointSec: Number(clip.inPoint.seconds),
                outPointSec: Number(clip.outPoint.seconds),
                mediaPath: mp
              });
            }
          }
        }
        for (var a = 0; a < seq.audioTracks.numTracks; a++) {
          var at = seq.audioTracks[a];
          for (var ac = 0; ac < at.clips.numItems; ac++) {
            var aclip = at.clips[ac];
            if (aclip.isSelected()) {
              var amp = "";
              try { amp = aclip.projectItem ? aclip.projectItem.getMediaPath() : ""; } catch (e) {}
              info.selectedClips.push({
                type: "audio",
                trackIndex: a,
                clipIndex: ac,
                name: aclip.name,
                startSec: Number(aclip.start.seconds),
                endSec: Number(aclip.end.seconds),
                inPointSec: Number(aclip.inPoint.seconds),
                outPointSec: Number(aclip.outPoint.seconds),
                mediaPath: amp
              });
            }
          }
        }
      }
      return ok(info);
    } catch (e) {
      return fail("getProjectInfo error: " + e.toString());
    }
  }

  function getFirstMediaPathForSilence() {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      var groups = [seq.audioTracks,seq.videoTracks], fallback = null;
      for (var kind = 0; kind < groups.length; kind++) {
        var tracks = groups[kind];
        for (var ti = 0; ti < tracks.numTracks; ti++) {
          var clips = tracks[ti].clips;
          for (var ci = 0; ci < clips.numItems; ci++) {
            var clip = clips[ci];
            var selected = clip.isSelected();
            if (!clip.projectItem || (!selected && fallback)) continue;
            var mediaPath = "";
            try { mediaPath = clip.projectItem.getMediaPath(); } catch (ignored) {}
            if (!mediaPath) continue;
            var data = {
              mediaPath:mediaPath, clipName:clip.name, startSec:Number(clip.start.seconds),
              endSec:Number(clip.end.seconds), inPointSec:Number(clip.inPoint.seconds),
              trackIndex:ti, sequenceId:String(seq.sequenceID || seq.name), kind:kind ? "video" : "audio"
            };
            try { data.retimed = clip.isSpeedReversed() || Math.abs(clip.getSpeed()-1) > 0.0001; } catch (ignoredSpeed) {}
            if (selected) return ok(data);
            if (!fallback) fallback = data;
          }
        }
      }
      return fallback ? ok(fallback) : fail("No clip found on timeline. Select a clip first.");
    } catch (e) { return fail("getFirstMediaPathForSilence error: " + e.toString()); }
  }

  function mediaLength(item, hint) {
    if (Number(hint) > 0) return Number(hint);
    try {
      var len = Number(item.getOutPoint().seconds) - Number(item.getInPoint().seconds);
      if (isFinite(len) && len > 0 && len < 86400) return len;
    } catch (ignored) {}
    return 3.0;
  }

  function ensureClipDurationES3(track, item, startSec, durSec) {
    if (!track || !item || !(Number(durSec) > 0)) return false;
    try {
      var targetEnd = Number(startSec) + Number(durSec);
      for (var c = 0; c < track.clips.numItems; c++) {
        var cl = track.clips[c];
        if (cl && cl.projectItem && cl.projectItem.nodeId === item.nodeId && Math.abs(Number(cl.start.seconds) - Number(startSec)) < 0.05) {
          if (Math.abs(Number(cl.end.seconds) - targetEnd) > 0.04) {
            var nt = new Time(); nt.seconds = targetEnd;
            cl.end = nt;
          }
          return true;
        }
      }
    } catch (e) {}
    return false;
  }

  function checkOverlayPlan(plan,expected) {
    try {
      var seq=app.project.activeSequence;
      if(!seq)return fail("لا يوجد سيكونس مفتوح في بريمير.");
      var id=String(seq.sequenceID||seq.name);
      if(expected && expected!==id)return fail("تم تغيير السيكونس أثناء التنفيذ.");
      var maxTrack = 0;
      for (var mt = 0; mt < plan.length; mt++) {
        var ti = Number(plan[mt].track) || 0;
        if (ti > maxTrack) maxTrack = ti;
      }
      if (maxTrack >= seq.videoTracks.numTracks) ensureVideoTrack(seq, maxTrack);
      var endByTrack={};
      for(var i=0;i<plan.length;i++){
        var it=plan[i],tr=seq.videoTracks[it.track],label="V"+(Number(it.track)+1)+" ("+Number(it.start).toFixed(1)+"ث)";
        if(!tr||it.track>=seq.videoTracks.numTracks)return fail("المسار غير موجود: "+label);
        if(tr.isLocked&&tr.isLocked())return fail("المسار مقفول: "+label);
        if(it.start<0||!(it.duration>0)||endByTrack[it.track]>it.start+0.00001)return fail("تعارض في التوقيت عند "+label);
        var end=it.start+it.duration;
        endByTrack[it.track]=end;
        for(var k=0;k<tr.clips.numItems;k++){
          var clip=tr.clips[k];
          if(Number(clip.start.seconds)<end-.00001 && Number(clip.end.seconds)>it.start+.00001)return fail("المسار مشغول عند "+label+" — اختر مساراً فارغاً أو انقل الكليب المتداخل.");
        }
      }
      return ok({sequence:id});
    }catch(e){return fail(String(e));}
  }
  function setItemTrimRangeES3(item, durSec) {
    if (!item || !(Number(durSec) > 0)) return false;
    try {
      var tIn = new Time(); tIn.seconds = 0;
      var tOut = new Time(); tOut.seconds = Number(durSec);
      item.setInPoint(tIn.ticks, 4);
      item.setOutPoint(tOut.ticks, 4);
      return true;
    } catch (e) { return false; }
  }

  function applyTailFadeOutES3(seq, trackIdx, clipStartSec, fadeSec) {
    try {
      app.enableQE();
      var qeSeq = qe.project.getActiveSequence();
      if (!qeSeq) return false;
      var tr = qe.project.getVideoTransitionByName("Cross Dissolve");
      if (!tr || !tr.name) return false;
      var qt = qeSeq.getVideoTrackAt(trackIdx);
      if (!qt) return false;
      var fps = getFps(seq);
      var frames = Math.max(4, Math.min(12, Math.round((Number(fadeSec) || 0.3) * fps)));
      var tc = framesToTc(frames, fps);
      var target = null, bestDiff = 0.12;
      for (var qi = 0; qi < qt.numItems; qi++) {
        var it = qt.getItemAt(qi);
        if (!it || qeItemKind(it) !== "Clip") continue;
        var stSec = -1;
        try {
          if (it.start && typeof it.start.ticks !== "undefined") stSec = ticksToSec(it.start.ticks);
          else if (it.start && typeof it.start.secs !== "undefined") stSec = Number(it.start.secs);
        } catch (eT) {}
        if (stSec >= 0) {
          var diff = Math.abs(stSec - clipStartSec);
          if (diff < bestDiff) { bestDiff = diff; target = it; }
        }
      }
      if (!target) return false;
      try { if (target.addTransition(tr, false, tc) === true) return true; } catch (e1) {}
      try { if (target.addTransition(tr, false) === true) return true; } catch (e2) {}
      return false;
    } catch (e) { return false; }
  }

  function placeOverlays(plan,expected){
    var count=0;
    try {
      var checked=checkOverlayPlan(plan,expected);
      if(!/["']?ok["']?\s*:\s*true/.test(checked))return checked;
      var seq=app.project.activeSequence,items=[],i,it;
      for(i=0;i<plan.length;i++){
        it=plan[i];
        if(!(new File(it.file)).exists)return fail("Missing render file.");
        var bin=getOrCreateMediaLabBinForPath(it.file,"Media");
        var item=importAndFindItem(bin,it.file);
        if(!item)return fail("Cannot import "+it.file);
        items.push(item);
      }
      for(i=0;i<plan.length;i++){
        it=plan[i];var time=new Time();time.seconds=it.start;
        if(Number(it.duration)>0) setItemTrimRangeES3(items[i], it.duration);
        if(seq.videoTracks[it.track].overwriteClip(items[i],time)===false)throw new Error("V"+(it.track+1));
        if(Number(it.duration)>0) ensureClipDurationES3(seq.videoTracks[it.track], items[i], it.start, it.duration);
        if(it.fadeOut !== false) applyTailFadeOutES3(seq, it.track, it.start, Number(it.fadeSec) || 0.3);
        count++;
      }
      return ok({inserted:count});
    }catch(e){return fail("Inserted "+count+" / "+plan.length+" • "+e.toString());}
  }

  function replaceClipInPlace(filePath, targetTrackIndex, timeSec, durationHint, expected) {
    try {
      if (!app.project) return fail("No active project.");
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence open.");
      var f = new File(filePath);
      if (!f.exists) return fail("File does not exist: " + filePath);

      if (expected && expected.sequenceId && String(seq.sequenceID || seq.name) !== expected.sequenceId) return fail("Sequence changed.");
      var tSecNow = Math.max(0, Number(timeSec) || 0);
      var time = new Time();
      time.seconds = tSecNow;
      var idx = typeof targetTrackIndex === "number" && targetTrackIndex >= 0 ? targetTrackIndex : 0;
      var safeIdx = ensureVideoTrack(seq, idx);
      var track = seq.videoTracks[safeIdx];
      if (track && track.isLocked && track.isLocked()) return fail("Track is locked.");
      var bin = getOrCreateMediaLabBinForPath(filePath, "Media");
      var existing = importAndFindItem(bin, filePath);
      if (!existing) return fail("Imported file not found in MediaLab Assets bin.");
      if (Number(durationHint) > 0) {
        try { setItemTrimRangeES3(existing, Number(durationHint)); } catch (_) {}
      }
      if (seq.videoTracks[safeIdx].overwriteClip(existing, time) === false) {
        return fail("Premiere could not replace clip in place.");
      }
      return ok({ replaced: true, trackType: "video", trackIndex: safeIdx, timeSec: tSecNow, name: existing.name });
    } catch (e) {
      return fail("replaceClipInPlace error: " + e.toString());
    }
  }

  function insertMediaAtTime(filePath, targetTrackIndex, timeSec, isAudioOnly, durationHint) {
    try {
      if (!app.project) return fail("No active project.");
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence open.");
      var f = new File(filePath);
      if (!f.exists) return fail("File does not exist: " + filePath);

      var bin = getOrCreateMediaLabBinForPath(filePath, isAudioOnly ? "Audio" : "Media");
      var existing = importAndFindItem(bin, filePath);
      if (!existing) return fail("Imported file not found in MediaLab Assets bin.");

      var tSecNow = Math.max(0, Number(timeSec) || 0);
      var time = new Time();
      time.seconds = tSecNow;
      var idx = typeof targetTrackIndex === "number" && targetTrackIndex >= 0 ? targetTrackIndex : 1;

if (isAudioOnly) {
        var aIdx = findFreeTrackES3(seq.audioTracks, idx, tSecNow, mediaLength(existing,durationHint));
        if (seq.audioTracks[aIdx].overwriteClip(existing, time) === false) return fail("Premiere could not insert audio.");
        return ok({ inserted: true, trackType: "audio", trackIndex: aIdx, timeSec: tSecNow, name: existing.name });
      } else {
        var safeIdx = ensureVideoTrack(seq, idx);
        var vIdx = findFreeTrackES3(seq.videoTracks, safeIdx, tSecNow, mediaLength(existing,durationHint));
        if (seq.videoTracks[vIdx].overwriteClip(existing, time) === false) return fail("Premiere could not insert video.");
        return ok({ inserted: true, trackType: "video", trackIndex: vIdx, timeSec: tSecNow, name: existing.name });
      }
    } catch (e) {
      return fail("insertMediaAtTime error: " + e.toString());
    }
  }

  function importAndInsertMedia(filePath, targetTrackIndex, insertAtPlayhead, isAudioOnly, durationHint, fadeOut) {
    try {
      if (!app.project) return fail("No active project.");
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence open.");
      var f = new File(filePath);
      if (!f.exists) return fail("File does not exist: " + filePath);

      var bin = getOrCreateMediaLabBinForPath(filePath, isAudioOnly ? "Audio" : "Media");
      var existing = importAndFindItem(bin, filePath);
      if (!existing) return fail("Imported file not found in MediaLab Assets bin.");

      var time = insertAtPlayhead !== false ? seq.getPlayerPosition() : new Time();
      var idx = typeof targetTrackIndex === "number" && targetTrackIndex >= 0 ? targetTrackIndex : 1;

      var tSecNow = Number(time.seconds) || 0;
      if (isAudioOnly) {
        var aIdx = findFreeTrackES3(seq.audioTracks, idx, tSecNow, mediaLength(existing,durationHint));
        if (seq.audioTracks[aIdx].overwriteClip(existing, time) === false) return fail("Premiere could not insert audio.");
        return ok({ inserted: true, trackType: "audio", trackIndex: aIdx, timeSec: tSecNow, name: existing.name });
      } else {
        if (fadeOut && Number(durationHint) > 0) setItemTrimRangeES3(existing, Number(durationHint));
        var safeIdx = ensureVideoTrack(seq, idx);
        var vIdx = findFreeTrackES3(seq.videoTracks, safeIdx, tSecNow, mediaLength(existing,durationHint));
        if (seq.videoTracks[vIdx].overwriteClip(existing, time) === false) return fail("تعذّر إدراج الفيديو على التايملاين.");
        if (fadeOut && Number(durationHint) > 0) ensureClipDurationES3(seq.videoTracks[vIdx], existing, tSecNow, Number(durationHint));
        if (fadeOut) applyTailFadeOutES3(seq, vIdx, tSecNow, 0.3);
        return ok({ inserted: true, trackType: "video", trackIndex: vIdx, timeSec: tSecNow, name: existing.name });
      }
    } catch (e) {
      return fail("importAndInsertMedia error: " + e.toString());
    }
  }

  function insertMogrt(mogrtPath, targetTrackIndex) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      var f = new File(mogrtPath);
      if (!f.exists) return fail("MOGRT file not found: " + mogrtPath);
      var posTicks = seq.getPlayerPosition().ticks;
      var vTrack = ensureVideoTrack(seq, typeof targetTrackIndex === "number" ? targetTrackIndex : 1);
      var newClip = seq.importMGT(mogrtPath, posTicks, vTrack, 0);
      if (!newClip) return fail("Premiere failed to insert MOGRT.");
      return ok({ inserted: true, name: newClip.name, trackIndex: vTrack });
    } catch (e) {
      return fail("insertMogrt error: " + e.toString());
    }
  }

  function addSmartZoom(scalePct, posXNorm, posYNorm, durationSec, easeType, targetTrackIndex, timeSec) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      var playhead = (typeof timeSec === "number" && !isNaN(timeSec) && timeSec >= 0) ? timeSec : Number(seq.getPlayerPosition().seconds);
      var dur = Math.max(0.4, Number(durationSec) || 2.5);
      var zoomRatio = Math.max(105, Math.min(300, Number(scalePct) || 135));

      // Priority 1: Selected clip under playhead; Priority 2: Topmost clip under playhead; Priority 3: Any selected clip
      var targetClip = null;
      var chosenTrack = typeof targetTrackIndex === "number" ? targetTrackIndex : -1;
      var fallbackUnder = null, fallbackTrack = -1;
      var fallbackSel = null, fallbackSelTrack = -1;

      for (var v = seq.videoTracks.numTracks - 1; v >= 0; v--) {
        if (chosenTrack >= 0 && v !== chosenTrack) continue;
        var vt = seq.videoTracks[v];
        for (var c = 0; c < vt.clips.numItems; c++) {
          var clip = vt.clips[c];
          var under = (Number(clip.start.seconds) <= playhead + 0.02 && Number(clip.end.seconds) >= playhead - 0.02);
          if (under && clip.isSelected()) {
            targetClip = clip; chosenTrack = v; break;
          }
          if (under && !fallbackUnder) {
            fallbackUnder = clip; fallbackTrack = v;
          }
          if (clip.isSelected() && !fallbackSel) {
            fallbackSel = clip; fallbackSelTrack = v;
          }
        }
        if (targetClip) break;
      }
      if (!targetClip && fallbackUnder) { targetClip = fallbackUnder; chosenTrack = fallbackTrack; }
      if (!targetClip && fallbackSel) { targetClip = fallbackSel; chosenTrack = fallbackSelTrack; }

      if (!targetClip) {
        return fail("حرّك مؤشر التايم لاين فوق الكليب أو حدده أولاً.");
      }

      var props = findMotionProps(targetClip, true);
      if (!props || !props.scale) return fail("تعذر إيجاد خصائص Motion/Scale على الكليب.");
      var scaleProp = props.scale;
      var posProp = props.pos;

      var baseScale = 100;
      try { baseScale = Number(scaleProp.getValue()) || 100; } catch (eB) {}
      if (!(baseScale > 0) || isNaN(baseScale)) baseScale = 100;
      var targetScale = baseScale * zoomRatio / 100;

      var clipTimelineStart = Number(targetClip.start.seconds);
      var clipTimelineEnd = Number(targetClip.end.seconds);
      var clipInPoint = Number(targetClip.inPoint.seconds);
      var clipOutPoint = Number(targetClip.outPoint.seconds);
      var maxDur = Math.max(0.4, clipOutPoint - clipInPoint);
      if (dur > maxDur) dur = maxDur;

      var relStart = clipInPoint + Math.max(0, playhead - clipTimelineStart);
      if (relStart + dur > clipOutPoint) relStart = Math.max(clipInPoint, clipOutPoint - dur);
      var rampIn = easeType === "fast" ? 0.25 : (easeType === "gentle" ? 0.75 : 0.45);
      if (rampIn * 2.2 > dur) rampIn = dur * 0.35;
      var relHoldEnd = relStart + Math.max(rampIn, dur - rampIn);
      var relEnd = relStart + dur;

      scaleProp.setTimeVarying(true);
      scaleProp.addKey(relStart);
      scaleProp.setValueAtKey(relStart, baseScale, true);
      scaleProp.addKey(relStart + rampIn);
      scaleProp.setValueAtKey(relStart + rampIn, targetScale, true);
      scaleProp.addKey(relHoldEnd);
      scaleProp.setValueAtKey(relHoldEnd, targetScale, true);
      scaleProp.addKey(relEnd);
      scaleProp.setValueAtKey(relEnd, baseScale, true);

      try {
        scaleProp.setInterpolationTypeAtKey(relStart, 5, true);
        scaleProp.setInterpolationTypeAtKey(relStart + rampIn, 5, true);
        scaleProp.setInterpolationTypeAtKey(relHoldEnd, 5, true);
        scaleProp.setInterpolationTypeAtKey(relEnd, 5, true);
      } catch (e) {}

      if (posProp && typeof posXNorm === "number" && typeof posYNorm === "number") {
        var cx = 0.5, cy = 0.5;
        try {
          var pv = posProp.getValue();
          if (pv && pv.length >= 2) {
            cx = Number(pv[0]); cy = Number(pv[1]);
            if (isNaN(cx)) cx = 0.5;
            if (isNaN(cy)) cy = 0.5;
          }
        } catch (eP) {}
        var unitX = (cx > 2) ? (cx * 2) : 1;
        var unitY = (cy > 2) ? (cy * 2) : 1;
        var zFactor = zoomRatio / 100;
        var maxOff = Math.max(0, (zFactor - 1) * 0.45);
        var dx = Math.max(-maxOff, Math.min(maxOff, (0.5 - posXNorm) * (zFactor - 1)));
        var dy = Math.max(-maxOff, Math.min(maxOff, (0.5 - posYNorm) * (zFactor - 1)));
        var tx = cx + dx * unitX;
        var ty = cy + dy * unitY;

        posProp.setTimeVarying(true);
        posProp.addKey(relStart);
        posProp.setValueAtKey(relStart, [cx, cy], true);
        posProp.addKey(relStart + rampIn);
        posProp.setValueAtKey(relStart + rampIn, [tx, ty], true);
        posProp.addKey(relHoldEnd);
        posProp.setValueAtKey(relHoldEnd, [tx, ty], true);
        posProp.addKey(relEnd);
        posProp.setValueAtKey(relEnd, [cx, cy], true);
        try {
          posProp.setInterpolationTypeAtKey(relStart, 5, true);
          posProp.setInterpolationTypeAtKey(relStart + rampIn, 5, true);
          posProp.setInterpolationTypeAtKey(relHoldEnd, 5, true);
          posProp.setInterpolationTypeAtKey(relEnd, 5, true);
        } catch (ePi) {}
      }

      return ok({
        applied: true,
        clipName: targetClip.name,
        trackIndex: chosenTrack,
        scale: Math.round(targetScale * 10) / 10,
        focusX: posXNorm,
        focusY: posYNorm,
        durationSec: dur,
        easeType: easeType || "smooth"
      });
    } catch (e) {
      return fail("addSmartZoom error: " + e.toString());
    }
  }

  function removeSmartZoomAtPlayhead(trackIdx) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      var playhead = Number(seq.getPlayerPosition().seconds);
      var cleared = 0;
      for (var v = 0; v < seq.videoTracks.numTracks; v++) {
        if (typeof trackIdx === "number" && trackIdx >= 0 && v !== trackIdx) continue;
        var vt = seq.videoTracks[v];
        for (var c = 0; c < vt.clips.numItems; c++) {
          var clip = vt.clips[c];
          var under = (Number(clip.start.seconds) <= playhead + 0.02 && Number(clip.end.seconds) >= playhead - 0.02);
          if (!clip.isSelected() && !under) continue;
          var props = findMotionProps(clip, true);
          if (!props) continue;
          var touched = false;
          try {
            if (props.scale && props.scale.isTimeVarying()) {
              var restoreScale = 100;
              try {
                var keys = props.scale.getKeys();
                if (keys && keys.length > 0) {
                  var minV = Number(props.scale.getValueAtKey(keys[0]));
                  for (var k = 1; k < keys.length; k++) {
                    var kv = Number(props.scale.getValueAtKey(keys[k]));
                    if (!isNaN(kv) && kv > 0 && kv < minV) minV = kv;
                  }
                  if (!isNaN(minV) && minV > 0) restoreScale = minV;
                }
              } catch (ek) {}
              props.scale.setTimeVarying(false);
              props.scale.setValue(restoreScale, true);
              touched = true;
            }
          } catch (e1) {}
          try {
            if (props.pos && props.pos.isTimeVarying()) {
              props.pos.setTimeVarying(false);
              props.pos.setValue([0.5, 0.5], true);
              touched = true;
            }
          } catch (e2) {}
          if (touched) cleared++;
        }
      }
      return ok({ cleared: cleared });
    } catch (e) {
      return fail("removeSmartZoomAtPlayhead error: " + e.toString());
    }
  }

  function cutSilences(segmentsJson) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      var segments = typeof JSON !== "undefined" && JSON.parse ? JSON.parse(segmentsJson) : eval("(" + segmentsJson + ")");
      if (!segments || !segments.length) return fail("No silence segments provided.");
      for (var si=0;si<segments.length;si++) {
        var range = segments[si];
        if (!range || !isFinite(range.start) || !isFinite(range.end) || Number(range.start)<0 || Number(range.end)<=Number(range.start)) return fail("Invalid cut range.");
        range.start=Number(range.start);range.end=Number(range.end);
      }
      segments.sort(function(a,b){return a.start-b.start;});
      var merged = [];
      for (var mi=0;mi<segments.length;mi++) {
        var last = merged[merged.length-1];
        if (last && segments[mi].start <= last.end) last.end = Math.max(last.end,segments[mi].end);
        else merged.push(segments[mi]);
      }
      segments = merged;

      app.enableQE();
      var qeSeq = qe.project.getActiveSequence();
      if (!qeSeq) return fail("QE active sequence unavailable.");

      // Sort descending so cutting from end -> start preserves earlier timestamps
      segments.sort(function (a, b) { return b.start - a.start; });

      var fps = 30;
      try {
        var settings = seq.getSettings();
        if (settings && settings.videoFrameRate && settings.videoFrameRate.seconds > 0) {
          fps = 1 / settings.videoFrameRate.seconds;
        }
      } catch (e) {}

      function secToTimecode(sec) {
        var totalFrames = Math.max(0, Math.round(sec * fps));
        var f = totalFrames % Math.round(fps);
        var totalSec = Math.floor(totalFrames / Math.round(fps));
        var s = totalSec % 60;
        var m = Math.floor(totalSec / 60) % 60;
        var h = Math.floor(totalSec / 3600);
        function pad(n) { return n < 10 ? "0" + n : String(n); }
        return pad(h) + ":" + pad(m) + ":" + pad(s) + ":" + pad(f);
      }

      var cutsMade = 0;
      for (var i = 0; i < segments.length; i++) {
        var seg = segments[i];
        if (seg.end <= seg.start) continue;
        var tcEnd = secToTimecode(seg.end);
        var tcStart = secToTimecode(seg.start);

        // Razor across all video & audio tracks
        for (var vt = 0; vt < seq.videoTracks.numTracks; vt++) {
          try { qeSeq.getVideoTrackAt(vt).razor(tcEnd); } catch (e) {}
          try { qeSeq.getVideoTrackAt(vt).razor(tcStart); } catch (e) {}
        }
        for (var at = 0; at < seq.audioTracks.numTracks; at++) {
          try { qeSeq.getAudioTrackAt(at).razor(tcEnd); } catch (e) {}
          try { qeSeq.getAudioTrackAt(at).razor(tcStart); } catch (e) {}
        }

        // Validate all splits before removing any media. Never delete an unsplit clip.
        var groups = [seq.videoTracks, seq.audioTracks], candidates = [];
        var tolerance = 0.55 / fps;
        for (var g=0;g<groups.length;g++) {
          for (var ti=0;ti<groups[g].numTracks;ti++) {
            var track = groups[g][ti];
            if (track.isLocked && track.isLocked()) continue;
            for (var ci=track.clips.numItems-1;ci>=0;ci--) {
              var piece = track.clips[ci];
              var st=Number(piece.start.seconds),en=Number(piece.end.seconds);
              if (en <= seg.start+tolerance || st >= seg.end-tolerance) continue;
              if (st < seg.start-tolerance || en > seg.end+tolerance) {
                return fail("تعذّر التحقق من حدود القص. توقّف الحذف. راجع التايم لاين قبل إعادة المحاولة.");
              }
              candidates.push(piece);
            }
          }
        }
        if (!candidates.length) continue;
        for (var pi=0;pi<candidates.length;pi++) {
          if (candidates[pi].remove(true,true) === false) return fail("Premiere could not remove the cut.");
        }
        cutsMade++;
      }

      return ok({ cutsMade: cutsMade });
    } catch (e) {
      return fail("cutSilences error: " + e.toString());
    }
  }

  function duplicateSequence(newName) {
    try {
      var project = app.project;
      var seq = project && project.activeSequence;
      if (!seq) return fail("No active sequence.");
      var existing = {};
      var i;
      for (i = 0; i < project.sequences.numSequences; i++) {
        existing[project.sequences[i].sequenceID] = true;
      }
      if (!seq.clone()) return fail("Premiere could not duplicate the sequence.");
      var cloned = null;
      for (i = 0; i < project.sequences.numSequences; i++) {
        var candidate = project.sequences[i];
        if (!existing[candidate.sequenceID]) {
          if (cloned) return fail("Premiere returned more than one new sequence.");
          cloned = candidate;
        }
      }
      if (!cloned) return fail("Duplicated sequence could not be identified.");
      if (newName) cloned.name = newName;
      if (!project.openSequence(cloned.sequenceID)) return fail("Sequence duplicated but could not be opened.");
      return ok({ sequenceName: cloned.name, sequence: String(cloned.sequenceID) });
    } catch (e) {
      return fail("duplicateSequence error: " + e.toString());
    }
  }

  function addMarker(timeSec, name, comment, colorIndex) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      var t = typeof timeSec === "number" && timeSec >= 0 ? timeSec : Number(seq.getPlayerPosition().seconds);
      var m = seq.markers.createMarker(t);
      if (name) m.name = String(name);
      if (comment) m.comments = String(comment);
      if (typeof colorIndex === "number") m.setColorByIndex(colorIndex);
      return ok({ timeSec: t, name: m.name });
    } catch (e) {
      return fail("addMarker error: " + e.toString());
    }
  }

  function importSrtCaptions(srtPath) {
    try {
      if (!app.project) return fail("No active project.");
      var f = new File(srtPath);
      if (!f.exists) return fail("SRT file not found: " + srtPath);
      var bin = getOrCreateMediaLabBinForPath(srtPath, "SRT");
      app.project.importFiles([srtPath], true, bin, false);
      var item = findProjectItemByPath(bin, srtPath);
      var seq = app.project.activeSequence;
      if (seq && item) {
        try {
          seq.createCaptionTrack(item, 0);
          return ok({ imported: true, addedToCaptionTrack: true, name: item.name });
        } catch (e) {
          return ok({ imported: true, addedToCaptionTrack: false, name: item.name, note: "Imported to MediaLab Captions bin." });
        }
      }
      return ok({ imported: true, name: f.name });
    } catch (e) {
      return fail("importSrtCaptions error: " + e.toString());
    }
  }

  function applyBasicColor(exposure, contrast, saturation, temperature) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      app.enableQE();
      var qeSeq = qe.project.getActiveSequence();
      var lumetri = qe.project.getVideoEffectByName("Lumetri Color");
      var appliedCount = 0;

      for (var v = 0; v < seq.videoTracks.numTracks; v++) {
        var vt = seq.videoTracks[v];
        for (var c = 0; c < vt.clips.numItems; c++) {
          var clip = vt.clips[c];
          if (!clip.isSelected()) continue;
          // Ensure Lumetri Color exists
          var lumComp = null;
          for (var i = 0; i < clip.components.numItems; i++) {
            if (clip.components[i].displayName === "Lumetri Color") {
              lumComp = clip.components[i];
              break;
            }
          }
          if (!lumComp && lumetri && qeSeq) {
            try { var qcL = qeClipForDomIndex(qeSeq.getVideoTrackAt(v), c); if (qcL) qcL.addVideoEffect(lumetri); } catch (e) {}
            for (var j = 0; j < clip.components.numItems; j++) {
              if (clip.components[j].displayName === "Lumetri Color") {
                lumComp = clip.components[j];
                break;
              }
            }
          }
          if (lumComp) {
            var values = { Exposure: exposure, Contrast: contrast, Saturation: saturation, Temperature: temperature };
            var updated = {};
            var didApply = false;
            for (var p = 0; p < lumComp.properties.numItems; p++) {
              var prop = lumComp.properties[p];
              var pname = prop.displayName;
              if (updated[pname] || typeof values[pname] !== "number") continue;
              try {
                if (typeof prop.getValue() !== "number") continue;
                prop.setValue(values[pname], 1);
                var actual = prop.getValue();
                if (typeof actual !== "number" || Math.abs(actual - values[pname]) > 0.001) continue;
                updated[pname] = true;
                didApply = true;
              } catch (propertyError) {}
            }
            if (didApply) appliedCount++;
          }
        }
      }
      if (appliedCount === 0) return fail("Select at least one video clip to apply Lumetri Color.");
      return ok({ appliedCount: appliedCount });
    } catch (e) {
      return fail("applyBasicColor error: " + e.toString());
    }
  }


  // ---------------------------------------------------------------------
  // v3 helpers: QE index mapping, fps, motion props
  // ---------------------------------------------------------------------
  function getFps(seq) {
    var fps = 30;
    try {
      var tb = Number(seq.timebase);
      if (tb > 0) return TICKS_PER_SECOND / tb;
    } catch (e) {}
    try {
      var st = seq.getSettings();
      if (st && st.videoFrameRate && st.videoFrameRate.seconds > 0) fps = 1 / st.videoFrameRate.seconds;
    } catch (e2) {}
    return fps;
  }

  function framesToTc(frames, fps) {
    var f = Math.round(fps);
    var total = Math.max(0, Math.round(frames));
    var ff = total % f;
    var sec = Math.floor(total / f);
    function pad(n) { return n < 10 ? "0" + n : String(n); }
    return pad(Math.floor(sec / 3600)) + ":" + pad(Math.floor(sec / 60) % 60) + ":" + pad(sec % 60) + ":" + pad(ff);
  }

  // QE items include Empty gaps and Transitions; DOM clips do not.
  function qeItemKind(item) {
    var t;
    try { t = item.type; } catch (e) {}
    if (t === undefined || t === null) {
      var n = "";
      try { n = item.name; } catch (e2) {}
      return n ? "Clip" : "Empty";
    }
    return String(t);
  }

  function qeClipForDomIndex(qeTrack, domIndex) {
    var count = -1;
    for (var i = 0; i < qeTrack.numItems; i++) {
      var it = qeTrack.getItemAt(i);
      if (qeItemKind(it) === "Clip") {
        count++;
        if (count === domIndex) return it;
      }
    }
    return null;
  }

  function findMotionProps(clip, preferTransform) {
    var motion = null, transform = null;
    for (var m = 0; m < clip.components.numItems; m++) {
      var comp = clip.components[m];
      if (comp.displayName === "Motion") motion = comp;
      if (comp.displayName === "Transform") transform = comp;
    }
    var host = preferTransform ? (transform || motion) : (motion || transform);
    if (!host) return null;
    var out = { scale: null, pos: null };
    for (var p = 0; p < host.properties.numItems; p++) {
      var prop = host.properties[p];
      if (prop.displayName === "Scale") out.scale = prop;
      if (prop.displayName === "Position") out.pos = prop;
    }
    return out;
  }

  function isStillClip(clip) {
    var nm = String(clip.name || "");
    if (/^(ML_TR_|gfx_|hl_|lower-|title-)/i.test(nm)) return false;
    var p = "";
    try { p = clip.projectItem ? clip.projectItem.getMediaPath() : ""; } catch (e) {}
    var target = String(p || nm);
    return /\.(png|jpe?g|webp|bmp|tiff?|psd|ai|heic|avif)$/i.test(target);
  }

  // ---------------------------------------------------------------------
  // Auto transitions between cuts (touching clips on the same track)
  // ---------------------------------------------------------------------
  // ---------------------------------------------------------------------
  // Version-proof transition lookup (Premiere 26+ renamed classics to "(Legacy)")
  // ---------------------------------------------------------------------
  function qeTransitionList() {
    var out = [];
    try {
      var list = qe.project.getVideoTransitionList();
      if (list) { for (var i = 0; i < list.length; i++) out.push(String(list[i])); }
    } catch (e) {}
    return out;
  }

  function isRealQeTransition(t) {
    try {
      return !!(t && t.name && String(t.name).length > 0);
    } catch (e) {
      return false;
    }
  }

  function resolveVideoTransition(name, installed) {
    var rawName = String(name || "").replace(/^\s+|\s+$/g, "");
    var isImpactReq = /impact/i.test(rawName);
    var base = rawName.replace(/^FI:\s*/i, "").replace(/^Impact\s+/i, "").replace(/\s+Impacts$/i, "").replace(/^\s+|\s+$/g, "");
    var baseLow = base.toLowerCase();
    var rawLow = rawName.toLowerCase();
    var i, t;

    // 1. Search the real installed QE list first (avoids Premiere's empty dummy QETransition object!)
    var exact = null, impactMatch = null, partial = null;
    for (i = 0; i < installed.length; i++) {
      var cand = String(installed[i] || "");
      var cl = cand.toLowerCase();
      if (cl === rawLow || cl === ("impact " + baseLow) || cl === (baseLow + " impacts") || cl === ("fi: " + baseLow + " impacts")) {
        exact = cand;
        break;
      }
      if (isImpactReq && cl.indexOf("impact") !== -1 && cl.indexOf(baseLow) !== -1) {
        if (impactMatch === null || cand.length < impactMatch.length) impactMatch = cand;
      }
      if (!isImpactReq && (cl === baseLow || cl.indexOf(rawLow) === 0)) {
        if (partial === null || cand.length < partial.length) partial = cand;
      }
    }

    var pick = exact || impactMatch || partial;
    if (pick) {
      try {
        t = qe.project.getVideoTransitionByName(pick);
        if (isRealQeTransition(t)) return { tr: t, name: pick };
      } catch (e0) {}
    }

    // 2. Fallback direct lookup on known variants (strictly checking t.name)
    var variants = isImpactReq
      ? [rawName, "Impact " + base, base + " Impacts", "FI: " + base + " Impacts", "FilmImpact " + base]
      : [rawName, rawName + " (Legacy)", base];
    for (i = 0; i < variants.length; i++) {
      try {
        t = qe.project.getVideoTransitionByName(variants[i]);
        if (isRealQeTransition(t)) return { tr: t, name: String(t.name) };
      } catch (e) {}
    }
    return null;
  }

  function checkTransitions(namesPipe) {
    try {
      app.enableQE();
      var installed = qeTransitionList();
      var names = String(namesPipe).split("|");
      var found = [], resolved = [];
      for (var i = 0; i < names.length; i++) {
        var nm = String(names[i] || "");
        if (nm.indexOf("ML:") === 0) {
          found.push(nm); resolved.push(nm);
          continue;
        }
        var r = resolveVideoTransition(nm, installed);
        if (r) { found.push(nm); resolved.push(r.name); }
      }
      var installedImpact = [];
      for (var j = 0; j < installed.length; j++) {
        if (/impact/i.test(String(installed[j] || ""))) installedImpact.push(String(installed[j]));
      }
      return ok({ available: found, resolvedNames: resolved, installedCount: installed.length, installedImpact: installedImpact });
    } catch (e) {
      return fail("checkTransitions error: " + e.toString());
    }
  }

  function findEffectProp(clip, compHints, propHints) {
    for (var c = 0; c < clip.components.numItems; c++) {
      var comp = clip.components[c];
      var cn = String(comp.displayName || comp.matchName || "").toLowerCase();
      var compOk = false;
      for (var h = 0; h < compHints.length; h++) {
        if (cn.indexOf(compHints[h]) !== -1) { compOk = true; break; }
      }
      if (!compOk) continue;
      for (var p = 0; p < comp.properties.numItems; p++) {
        var prop = comp.properties[p];
        var pn = String(prop.displayName || "").toLowerCase();
        for (var k = 0; k < propHints.length; k++) {
          if (pn === propHints[k] || pn.indexOf(propHints[k]) !== -1) return prop;
        }
      }
    }
    return null;
  }

  function setKf(prop, tSec, val) {
    if (!prop) return false;
    var sec = Number(tSec);
    if (isNaN(sec) || sec < 0) sec = 0;
    try {
      if (!prop.isTimeVarying()) prop.setTimeVarying(true);
      prop.addKey(sec);
      prop.setValueAtKey(sec, val, true);
      try { prop.setInterpolationTypeAtKey(sec, 5, true); } catch (e0) {}
      return true;
    } catch (e) {
      return false;
    }
  }

  function grabCoreClipPropsFast(cl, needMotion, needOp) {
    var res = { scale: null, pos: null, rot: null, op: null };
    if (!cl || !cl.components) return res;
    var nC = cl.components.numItems;
    for (var i = 0; i < nC; i++) {
      var c = cl.components[i];
      var cn = String(c.displayName || c.matchName || "").toLowerCase();
      if (needMotion && cn.indexOf("motion") !== -1) {
        var nP = c.properties.numItems;
        for (var p = 0; p < nP; p++) {
          var pr = c.properties[p];
          var pn = String(pr.displayName || "").toLowerCase();
          if (pn === "scale") res.scale = pr;
          else if (pn === "position") res.pos = pr;
          else if (pn === "rotation") res.rot = pr;
        }
        if (!needOp) break;
      } else if (needOp && cn.indexOf("opacity") !== -1) {
        var nP2 = c.properties.numItems;
        for (var p2 = 0; p2 < nP2; p2++) {
          var pr2 = c.properties[p2];
          if (String(pr2.displayName || "").toLowerCase() === "opacity") { res.op = pr2; break; }
        }
        if (!needMotion) break;
      }
      if ((!needMotion || (res.scale && res.pos)) && (!needOp || res.op)) break;
    }
    return res;
  }

  function applyDirectClipEdgeTransition(seq, baseTrackIdx, cutSec, durSec, mlName, knownIdxA, knownIdxB) {
    var domTrack = seq.videoTracks[baseTrackIdx];
    if (!domTrack) return { ok: false, err: "Track unavailable." };
    var idxA = (typeof knownIdxA === "number" && knownIdxA >= 0) ? knownIdxA : -1;
    var idxB = (typeof knownIdxB === "number" && knownIdxB >= 1) ? knownIdxB : -1;
    if (idxA < 0 || idxB < 1) {
      for (var d = 1; d < domTrack.clips.numItems; d++) {
        if (Math.abs(Number(domTrack.clips[d].start.seconds) - cutSec) < 0.08) { idxB = d; idxA = d - 1; break; }
      }
    }
    if (idxB < 1 || idxA < 0) return { ok: false, err: "Cut clips not found." };
    var dur = Math.max(0.2, Math.min(2.0, Number(durSec) || 0.5));
    var half = dur / 2;

    var key = String(mlName || "").replace(/^ML:/, "").toLowerCase();
    var needMotion = /zoom|whip|spin|tilt|shake|glitch|pop|diagonal/.test(key);
    var needOp = !needMotion || /zoom|black|dip|fade|blur|burn|dissolve/.test(key);
    var written = 0;

    function applyToClip(clipIdx, isOutgoing) {
      var cl = domTrack.clips[clipIdx];
      if (!cl) return;
      var tIn = Number(cl.inPoint.seconds) || 0;
      var tOut = Number(cl.outPoint.seconds) || (tIn + 1);
      var clipLen = Math.max(0.05, tOut - tIn);
      var h = Math.min(half, clipLen * 0.45);
      var tStart = isOutgoing ? Math.max(tIn, tOut - h) : tIn;
      var tEnd = isOutgoing ? tOut : Math.min(tOut, tIn + h);
      var tA = isOutgoing ? tStart : tEnd;   // neutral
      var tB = isOutgoing ? tEnd : tStart;   // peak right at the cut

      // Fast single-pass lookup of built-in Motion & Opacity (zero QE effect injection overhead!)
      var pr = grabCoreClipPropsFast(cl, needMotion, needOp);

      if (key.indexOf("zoom in") !== -1 || key.indexOf("zoom blur in") !== -1) {
        if (setKf(pr.scale, tA, 100)) written++;
        if (setKf(pr.scale, tB, 145)) written++;
        if (setKf(pr.op, tA, 100)) written++;
        if (setKf(pr.op, tB, 70)) written++;
      } else if (key.indexOf("zoom out") !== -1 || key.indexOf("zoom blur out") !== -1) {
        if (setKf(pr.scale, tA, 100)) written++;
        if (setKf(pr.scale, tB, 80)) written++;
        if (setKf(pr.op, tA, 100)) written++;
        if (setKf(pr.op, tB, 70)) written++;
      } else if (key.indexOf("micro zoom") !== -1 || key.indexOf("elastic pop") !== -1) {
        if (setKf(pr.scale, tA, 100)) written++;
        if (setKf(pr.scale, tB, 118)) written++;
      } else if (key.indexOf("whip pan left") !== -1) {
        if (setKf(pr.pos, tA, [0.5, 0.5])) written++;
        if (setKf(pr.pos, tB, isOutgoing ? [0.18, 0.5] : [0.82, 0.5])) written++;
        if (setKf(pr.scale, tA, 100)) written++;
        if (setKf(pr.scale, tB, 115)) written++;
      } else if (key.indexOf("whip pan right") !== -1) {
        if (setKf(pr.pos, tA, [0.5, 0.5])) written++;
        if (setKf(pr.pos, tB, isOutgoing ? [0.82, 0.5] : [0.18, 0.5])) written++;
        if (setKf(pr.scale, tA, 100)) written++;
        if (setKf(pr.scale, tB, 115)) written++;
      } else if (key.indexOf("whip pan up") !== -1) {
        if (setKf(pr.pos, tA, [0.5, 0.5])) written++;
        if (setKf(pr.pos, tB, isOutgoing ? [0.5, 0.2] : [0.5, 0.8])) written++;
        if (setKf(pr.scale, tA, 100)) written++;
        if (setKf(pr.scale, tB, 115)) written++;
      } else if (key.indexOf("whip pan down") !== -1) {
        if (setKf(pr.pos, tA, [0.5, 0.5])) written++;
        if (setKf(pr.pos, tB, isOutgoing ? [0.5, 0.8] : [0.5, 0.2])) written++;
        if (setKf(pr.scale, tA, 100)) written++;
        if (setKf(pr.scale, tB, 115)) written++;
      } else if (key.indexOf("diagonal whip") !== -1) {
        if (setKf(pr.pos, tA, [0.5, 0.5])) written++;
        if (setKf(pr.pos, tB, isOutgoing ? [0.76, 0.24] : [0.24, 0.76])) written++;
        if (setKf(pr.scale, tA, 100)) written++;
        if (setKf(pr.scale, tB, 118)) written++;
      } else if (key.indexOf("spin") !== -1) {
        var ang = key.indexOf("ccw") !== -1 ? -45 : 45;
        if (setKf(pr.rot, tA, 0)) written++;
        if (setKf(pr.rot, tB, isOutgoing ? ang : -ang)) written++;
        if (setKf(pr.scale, tA, 100)) written++;
        if (setKf(pr.scale, tB, 130)) written++;
      } else if (key.indexOf("tilt") !== -1) {
        var tAng = key.indexOf("left") !== -1 ? -10 : 10;
        if (setKf(pr.rot, tA, 0)) written++;
        if (setKf(pr.rot, tB, tAng)) written++;
        if (setKf(pr.scale, tA, 100)) written++;
        if (setKf(pr.scale, tB, 114)) written++;
      } else if (key.indexOf("shake") !== -1 || key.indexOf("glitch") !== -1) {
        if (setKf(pr.pos, tA, [0.5, 0.5])) written++;
        if (setKf(pr.pos, tB, isOutgoing ? [0.53, 0.47] : [0.47, 0.53])) written++;
        if (setKf(pr.scale, tA, 100)) written++;
        if (setKf(pr.scale, tB, 115)) written++;
      } else if (key.indexOf("black") !== -1 || key.indexOf("dip") !== -1) {
        if (setKf(pr.op, tA, 100)) written++;
        if (setKf(pr.op, tB, 0)) written++;
      } else {
        // Soft Cut / Smooth Fade / Default Clean Cut (0 handles, ultra-fast!)
        if (setKf(pr.op, tA, 100)) written++;
        if (setKf(pr.op, tB, 18)) written++;
      }
    }

    applyToClip(idxA, true);
    applyToClip(idxB, false);
    if (written === 0) return { ok: false, err: "Could not write Motion/Opacity keyframes on V" + (baseTrackIdx + 1) + "." };
    return { ok: true, direct: true, keyframes: written };
  }

  function applyProceduralTransitionAtCut(seq, qeSeq, baseTrackIdx, cutSec, durSec, mlName, cachedAdjItem, knownIdxA, knownIdxB) {
    var adjItem = (cachedAdjItem !== undefined) ? cachedAdjItem : findAdjustmentItem(app.project.rootItem);
    var target = baseTrackIdx + 1;
    // Automatically use ultra-fast Direct Clip-Edge Transitions if no Adjustment Layer exists or no track above!
    if (!adjItem || target >= seq.videoTracks.numTracks) {
      return applyDirectClipEdgeTransition(seq, baseTrackIdx, cutSec, durSec, mlName, knownIdxA, knownIdxB);
    }

    var dur = Math.max(0.2, Math.min(2.0, Number(durSec) || 0.6));
    var half = dur / 2;
    var sSec = Math.max(0, cutSec - half);
    var eSec = cutSec + half;
    var st = new Time(); st.seconds = sSec;
    seq.videoTracks[target].overwriteClip(adjItem, st);

    var tTrack = seq.videoTracks[target];
    var newClip = null, newIdx = -1;
    for (var c = 0; c < tTrack.clips.numItems; c++) {
      if (Math.abs(Number(tTrack.clips[c].start.seconds) - sSec) < 0.05) { newClip = tTrack.clips[c]; newIdx = c; break; }
    }
    if (!newClip) return { ok: false, err: "Could not insert adjustment clip." };
    try { var et = new Time(); et.seconds = eSec; newClip.end = et; } catch (e0) {}
    try { newClip.name = "ML_TR_" + String(mlName || "Transition"); } catch (eNm) {}

    var qc = qeClipForDomIndex(qeSeq.getVideoTrackAt(target), newIdx);
    if (!qc) return { ok: false, err: "QE clip lookup failed." };

    var key = String(mlName || "").replace(/^ML:/, "").toLowerCase();
    var needTransform = /zoom|whip|spin|shake|glitch|pop|tilt|diagonal|pulse/.test(key);
    var needBlur = /blur|whip|burn|fade|dissolve/.test(key);
    var needBright = /flash|burn|fade|dip/.test(key);

    if (needTransform) {
      var fxT = qe.project.getVideoEffectByName("Transform");
      if (fxT) try { qc.addVideoEffect(fxT); } catch (e1) {}
    }
    if (needBlur) {
      var fxB = qe.project.getVideoEffectByName("Gaussian Blur");
      if (fxB) try { qc.addVideoEffect(fxB); } catch (e2) {}
    }
    if (needBright) {
      var fxL = qe.project.getVideoEffectByName("Brightness & Contrast");
      if (fxL) try { qc.addVideoEffect(fxL); } catch (e3) {}
    }

    var clipRef = seq.videoTracks[target].clips[newIdx];
    var tp = findMotionProps(clipRef, true);
    var rotP = findEffectProp(clipRef, ["transform"], ["rotation"]);
    var useCompP = findEffectProp(clipRef, ["transform"], ["use composition"]);
    var shutP = findEffectProp(clipRef, ["transform"], ["shutter angle"]);
    try { if (useCompP) useCompP.setValue(0, true); if (shutP) shutP.setValue(180, true); } catch (eSh) {}
    var blurP = findEffectProp(clipRef, ["gaussian blur", "blur"], ["blurriness"]);
    var briP = findEffectProp(clipRef, ["brightness"], ["brightness"]);

    // Premiere Pro clip component keyframes use CLIP-LOCAL media time (inPoint..inPoint+dur), NOT sequence time!
    var inSec = 0;
    try { inSec = Number(clipRef.inPoint.seconds) || 0; } catch (eIn) { inSec = 0; }
    var t0 = inSec, tm = inSec + dur * 0.5, t1 = inSec + dur;
    var tQ1 = inSec + dur * 0.25, tQ3 = inSec + dur * 0.75;

    if (key.indexOf("zoom in") !== -1 || key.indexOf("zoom blur in") !== -1) {
      setKf(tp && tp.scale, t0, 100); setKf(tp && tp.scale, tm, 165); setKf(tp && tp.scale, t1, 100);
    } else if (key.indexOf("zoom out") !== -1 || key.indexOf("zoom blur out") !== -1) {
      setKf(tp && tp.scale, t0, 100); setKf(tp && tp.scale, tm, 72); setKf(tp && tp.scale, t1, 100);
    } else if (key.indexOf("micro zoom") !== -1) {
      setKf(tp && tp.scale, t0, 100); setKf(tp && tp.scale, tm, 116); setKf(tp && tp.scale, t1, 100);
    } else if (key.indexOf("elastic pop") !== -1) {
      setKf(tp && tp.scale, t0, 100); setKf(tp && tp.scale, tQ1, 90); setKf(tp && tp.scale, tm, 138); setKf(tp && tp.scale, tQ3, 96); setKf(tp && tp.scale, t1, 100);
    }

    if (key.indexOf("whip pan left") !== -1) {
      setKf(tp && tp.pos, t0, [0.5, 0.5]); setKf(tp && tp.pos, tm, [0.18, 0.5]); setKf(tp && tp.pos, t1, [0.5, 0.5]);
      setKf(tp && tp.scale, t0, 100); setKf(tp && tp.scale, tm, 118); setKf(tp && tp.scale, t1, 100);
    } else if (key.indexOf("whip pan right") !== -1) {
      setKf(tp && tp.pos, t0, [0.5, 0.5]); setKf(tp && tp.pos, tm, [0.82, 0.5]); setKf(tp && tp.pos, t1, [0.5, 0.5]);
      setKf(tp && tp.scale, t0, 100); setKf(tp && tp.scale, tm, 118); setKf(tp && tp.scale, t1, 100);
    } else if (key.indexOf("whip pan up") !== -1) {
      setKf(tp && tp.pos, t0, [0.5, 0.5]); setKf(tp && tp.pos, tm, [0.5, 0.2]); setKf(tp && tp.pos, t1, [0.5, 0.5]);
      setKf(tp && tp.scale, t0, 100); setKf(tp && tp.scale, tm, 118); setKf(tp && tp.scale, t1, 100);
    } else if (key.indexOf("whip pan down") !== -1) {
      setKf(tp && tp.pos, t0, [0.5, 0.5]); setKf(tp && tp.pos, tm, [0.5, 0.8]); setKf(tp && tp.pos, t1, [0.5, 0.5]);
      setKf(tp && tp.scale, t0, 100); setKf(tp && tp.scale, tm, 118); setKf(tp && tp.scale, t1, 100);
    } else if (key.indexOf("diagonal whip ne") !== -1) {
      setKf(tp && tp.pos, t0, [0.5, 0.5]); setKf(tp && tp.pos, tm, [0.76, 0.24]); setKf(tp && tp.pos, t1, [0.5, 0.5]);
      setKf(tp && tp.scale, t0, 100); setKf(tp && tp.scale, tm, 124); setKf(tp && tp.scale, t1, 100);
    } else if (key.indexOf("diagonal whip sw") !== -1) {
      setKf(tp && tp.pos, t0, [0.5, 0.5]); setKf(tp && tp.pos, tm, [0.24, 0.76]); setKf(tp && tp.pos, t1, [0.5, 0.5]);
      setKf(tp && tp.scale, t0, 100); setKf(tp && tp.scale, tm, 124); setKf(tp && tp.scale, t1, 100);
    }

    if (key.indexOf("spin zoom cw") !== -1) {
      setKf(rotP, t0, 0); setKf(rotP, tm, 90); setKf(rotP, t1, 0);
      setKf(tp && tp.scale, t0, 100); setKf(tp && tp.scale, tm, 155); setKf(tp && tp.scale, t1, 100);
    } else if (key.indexOf("spin zoom ccw") !== -1) {
      setKf(rotP, t0, 0); setKf(rotP, tm, -90); setKf(rotP, t1, 0);
      setKf(tp && tp.scale, t0, 100); setKf(tp && tp.scale, tm, 155); setKf(tp && tp.scale, t1, 100);
    } else if (key.indexOf("spin cw") !== -1) {
      setKf(rotP, t0, 0); setKf(rotP, tm, 90); setKf(rotP, t1, 0);
      setKf(tp && tp.scale, t0, 100); setKf(tp && tp.scale, tm, 130); setKf(tp && tp.scale, t1, 100);
    } else if (key.indexOf("spin ccw") !== -1) {
      setKf(rotP, t0, 0); setKf(rotP, tm, -90); setKf(rotP, t1, 0);
      setKf(tp && tp.scale, t0, 100); setKf(tp && tp.scale, tm, 130); setKf(tp && tp.scale, t1, 100);
    } else if (key.indexOf("tilt left") !== -1) {
      setKf(rotP, t0, 0); setKf(rotP, tm, -14); setKf(rotP, t1, 0);
      setKf(tp && tp.scale, t0, 100); setKf(tp && tp.scale, tm, 118); setKf(tp && tp.scale, t1, 100);
    } else if (key.indexOf("tilt right") !== -1) {
      setKf(rotP, t0, 0); setKf(rotP, tm, 14); setKf(rotP, t1, 0);
      setKf(tp && tp.scale, t0, 100); setKf(tp && tp.scale, tm, 118); setKf(tp && tp.scale, t1, 100);
    }

    if (key.indexOf("camera shake") !== -1) {
      setKf(tp && tp.pos, t0, [0.5, 0.5]); setKf(tp && tp.pos, tQ1, [0.47, 0.53]); setKf(tp && tp.pos, tm, [0.54, 0.47]); setKf(tp && tp.pos, tQ3, [0.48, 0.52]); setKf(tp && tp.pos, t1, [0.5, 0.5]);
      setKf(tp && tp.scale, t0, 100); setKf(tp && tp.scale, tm, 114); setKf(tp && tp.scale, t1, 100);
    } else if (key.indexOf("glitch jolt") !== -1) {
      setKf(tp && tp.pos, t0, [0.5, 0.5]); setKf(tp && tp.pos, tQ1, [0.58, 0.48]); setKf(tp && tp.pos, tm, [0.42, 0.52]); setKf(tp && tp.pos, tQ3, [0.54, 0.49]); setKf(tp && tp.pos, t1, [0.5, 0.5]);
      setKf(tp && tp.scale, t0, 100); setKf(tp && tp.scale, tm, 126); setKf(tp && tp.scale, t1, 100);
    }

    if (needBlur && blurP) {
      var bPeak = key.indexOf("heavy") !== -1 ? 95 : (key.indexOf("soft") !== -1 ? 42 : 65);
      setKf(blurP, t0, 0); setKf(blurP, tm, bPeak); setKf(blurP, t1, 0);
    }
    if (needBright && briP) {
      var lPeak = (key.indexOf("black") !== -1 || key.indexOf("dip") !== -1 || key.indexOf("fade") !== -1) ? -85 : (key.indexOf("burn") !== -1 ? 75 : 95);
      setKf(briP, t0, 0); setKf(briP, tm, lPeak); setKf(briP, t1, 0);
    }

    return { ok: true };
  }

  function tryAddTransition(qeTrack, qeItem, trans, frames, fps, prevItem) {
    if (!isRealQeTransition(trans)) return false;
    var tc = framesToTc(frames, fps);
    var attempts = [
      function () { return qeItem.addTransition(trans, true, tc, "00:00:00:00", 0.5); },
      function () { return qeItem.addTransition(trans, true, tc); },
      function () { return qeItem.addTransition(trans, true); },
      function () { return prevItem ? prevItem.addTransition(trans, false, tc) : false; },
      function () { return qeItem.addTransition(trans); }
    ];
    for (var i = 0; i < attempts.length; i++) {
      var before = qeTrack.numItems;
      var okCall = false;
      try {
        var r = attempts[i]();
        if (r === true) okCall = true;
      } catch (e) {}
      if (okCall || qeTrack.numItems > before) return true;
    }
    // Last verification: check if startTransition was attached on qeItem
    try {
      if (qeItem.startTransition && qeItem.startTransition.name) return true;
    } catch (e2) {}
    return false;
  }


  function removeAllTransitions(trackIdx) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      app.enableQE();
      var qeSeq = qe && qe.project ? qe.project.getActiveSequence() : null;
      var removed = 0;
      var tFilter = (typeof trackIdx === "number" && !isNaN(trackIdx)) ? trackIdx : -1;

      // 1. Remove all ML_TR_* / ml_ct_* overlay transition clips from DOM video tracks
      for (var v = 0; v < seq.videoTracks.numTracks; v++) {
        var vt = seq.videoTracks[v];
        for (var c = vt.clips.numItems - 1; c >= 0; c--) {
          var cl = vt.clips[c];
          var clName = String(cl.name || "");
          if (clName.indexOf("ML_TR_") === 0 || clName.indexOf("ml_ct_") === 0) {
            try { cl.remove(false, true); removed++; } catch (e1) {}
          }
        }
      }

      // 2. Remove FilmImpact & native QE transitions using ALL 4 Premiere QE mechanisms
      if (qeSeq) {
        // Video tracks
        for (var qv = 0; qv < seq.videoTracks.numTracks; qv++) {
          if (tFilter >= 0 && qv !== tFilter) continue;
          var qt = qeSeq.getVideoTrackAt(qv);
          if (!qt) continue;

          // Pass 2a: QE track transition list (qt.numTransitions / qt.getTransitionAt)
          try {
            var beforeTr = qt.numTransitions || 0;
            for (var ti = beforeTr - 1; ti >= 0; ti--) {
              var trObj = qt.getTransitionAt(ti);
              if (trObj) {
                tryRemoveTransitionObjES3(trObj);
              }
            }
            var afterTr = qt.numTransitions || 0;
            if (beforeTr > afterTr) removed += (beforeTr - afterTr);
          } catch (eTrList) {}

          // Pass 2b: QE clip methods (exact inverse of qeItem.addTransition used by FilmImpact!)
          for (var qi = qt.numItems - 1; qi >= 0; qi--) {
            var item = qt.getItemAt(qi);
            if (!item) continue;
            if (qeItemKind(item) === "Transition") {
              if (tryRemoveTransitionObjES3(item)) removed++;
            } else {
              try {
                if (item.startTransition && item.startTransition.name) {
                  if (tryRemoveTransitionObjES3(item.startTransition)) removed++;
                }
              } catch (eSt) {}
              try {
                if (item.endTransition && item.endTransition.name) {
                  if (tryRemoveTransitionObjES3(item.endTransition)) removed++;
                }
              } catch (eEn) {}
              try {
                if (item.removeTransition) {
                  if (item.removeTransition(true) === true) removed++;
                  if (item.removeTransition(false) === true) removed++;
                }
              } catch (eRmTr) {}
            }
          }

          // Pass 2c: Second sweep on qt.numTransitions in case FilmImpact left trailing transitions
          try {
            var remTr2 = qt.numTransitions || 0;
            for (var ti2 = remTr2 - 1; ti2 >= 0; ti2--) {
              try {
                var tr2 = qt.getTransitionAt(ti2);
                if (tr2 && tr2.remove) { tr2.remove(); removed++; }
              } catch (eT2) {}
            }
          } catch (eTrList2) {}
        }

        // Audio tracks
        for (var qa = 0; qa < seq.audioTracks.numTracks; qa++) {
          if (tFilter >= 0 && qa !== tFilter) continue;
          var qat = qeSeq.getAudioTrackAt(qa);
          if (!qat) continue;
          try {
            var beforeATr = qat.numTransitions || 0;
            for (var ati = beforeATr - 1; ati >= 0; ati--) {
              var atrObj = qat.getTransitionAt(ati);
              if (atrObj) tryRemoveTransitionObjES3(atrObj);
            }
            var afterATr = qat.numTransitions || 0;
            if (beforeATr > afterATr) removed += (beforeATr - afterATr);
          } catch (eATrList) {}
          for (var qai = qat.numItems - 1; qai >= 0; qai--) {
            var aitem = qat.getItemAt(qai);
            if (!aitem) continue;
            if (qeItemKind(aitem) === "Transition") {
              if (tryRemoveTransitionObjES3(aitem)) removed++;
            } else {
              try { if (aitem.startTransition && aitem.startTransition.name && tryRemoveTransitionObjES3(aitem.startTransition)) removed++; } catch (eASt) {}
              try { if (aitem.endTransition && aitem.endTransition.name && tryRemoveTransitionObjES3(aitem.endTransition)) removed++; } catch (eAEn) {}
              try {
                if (aitem.removeTransition) {
                  if (aitem.removeTransition(true) === true) removed++;
                  if (aitem.removeTransition(false) === true) removed++;
                }
              } catch (eARm) {}
            }
          }
        }
      }

      // 3. Reset any direct-clip ML transition keyframes
      for (var rv = 0; rv < seq.videoTracks.numTracks; rv++) {
        if (tFilter >= 0 && rv !== tFilter) continue;
        var rvt = seq.videoTracks[rv];
        for (var rc = 0; rc < rvt.clips.numItems; rc++) {
          var rcl = rvt.clips[rc];
          if (!rcl || !rcl.components) continue;
          for (var cmp = 0; cmp < rcl.components.numItems; cmp++) {
            var cObj = rcl.components[cmp];
            var cname = String(cObj.displayName || "").toLowerCase();
            if (cname === "motion" || cname === "opacity" || cname === "transform" || cname.indexOf("gaussian blur") !== -1 || cname.indexOf("brightness") !== -1) {
              for (var pr = 0; pr < cObj.properties.numItems; pr++) {
                var pObj = cObj.properties[pr];
                try {
                  if (pObj.isTimeVarying && pObj.isTimeVarying()) {
                    var pName = String(pObj.displayName || "").toLowerCase();
                    pObj.setTimeVarying(false);
                    if (pName === "scale") pObj.setValue(100, true);
                    else if (pName === "position") pObj.setValue([0.5, 0.5], true);
                    else if (pName === "opacity") pObj.setValue(100, true);
                    else if (pName === "rotation" || pName === "blurriness" || pName === "brightness") pObj.setValue(0, true);
                    removed++;
                  }
                } catch (eR) {}
              }
            }
          }
        }
      }
      return ok({ removed: removed });
    } catch (e) {
      return fail(e.message);
    }
  }

  function importMediaToBin(filePath) {
    try {
      if (!app.project) return fail("No active project.");
      var f = new File(filePath);
      if (!f.exists) return fail("File does not exist: " + filePath);
      var bin = getOrCreateMediaLabBinForPath(filePath, "Media");
      var existing = importAndFindItem(bin, filePath);
      if (!existing) return fail("Imported file not found in MediaLab AI Studio bin.");
      try { existing.select(); } catch (eS) {}
      return ok({ imported: true, bin: "MediaLab AI Studio/" + bin.name, name: existing.name });
    } catch (e) {
      return fail("importMediaToBin error: " + e.toString());
    }
  }

  function collectTitleAnchorTimes(seq, baseTrackIdx) {
    var raw = [];
    var minTrack = Math.max(1, (typeof baseTrackIdx === "number" && baseTrackIdx >= 0) ? (baseTrackIdx + 1) : 1);
    for (var v = minTrack; v < seq.videoTracks.numTracks; v++) {
      var vt = seq.videoTracks[v];
      for (var c = 0; c < vt.clips.numItems; c++) {
        var cl = vt.clips[c];
        var nm = String(cl.name || "");
        var isTitleLike = (v >= minTrack + 1) ||
          /ML_GFX|ML_HL|title|heading|chapter|caption|mogrt|عنوان|كابشن/i.test(nm) ||
          /\.mov$|\.mogrt$/i.test(nm);
        if (isTitleLike) {
          var s = Number(cl.start.seconds) || 0;
          if (s > 0.15) raw.push(s);
        }
      }
    }
    try {
      if (seq.markers && seq.markers.numMarkers > 0) {
        var mk = seq.markers.getFirstMarker();
        while (mk) {
          var ms = Number(mk.start.seconds) || 0;
          if (ms > 0.15) raw.push(ms);
          mk = seq.markers.getNextMarker(mk);
        }
      }
    } catch (_) {}
    raw.sort(function (a, b) { return a - b; });
    var uniq = [];
    for (var i = 0; i < raw.length; i++) {
      if (!uniq.length || Math.abs(raw[i] - uniq[uniq.length - 1]) > 0.8) uniq.push(raw[i]);
    }
    return uniq;
  }

  function isNearAnyAnchor(sec, anchors, tol) {
    var t = Number(tol) || 1.5;
    for (var i = 0; i < anchors.length; i++) {
      if (Math.abs(sec - anchors[i]) <= t) return true;
    }
    return false;
  }

  function addTransitionsBetweenCuts(namesPipe, durSec, trackIdx, withAudio, coverageRatio, audioTrackIdx, audioStyle, audioDurSec, onlyTitleCuts) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      app.enableQE();
      var qeSeq = qe.project.getActiveSequence();
      if (!qeSeq) return fail("QE active sequence unavailable.");
      var fps = getFps(seq);
      var frames = Math.max(2, Math.round(Number(durSec) * fps));

      var names = String(namesPipe).split("|");
      var hasNativeName = false;
      for (var n0 = 0; n0 < names.length; n0++) {
        var nm0 = String(names[n0] || "");
        if (nm0 && nm0.indexOf("ML:") !== 0) { hasNativeName = true; break; }
      }
      var transitions = [];
      var installedTr = hasNativeName ? qeTransitionList() : [];
      var usedNames = [];
      for (var n = 0; n < names.length; n++) {
        var nm = String(names[n] || "");
        if (nm.indexOf("ML:") === 0) {
          transitions.push({ kind: "ml", name: nm });
          usedNames.push(nm);
          continue;
        }
        var rt = resolveVideoTransition(nm, installedTr);
        if (rt) { transitions.push({ kind: "native", tr: rt.tr, name: rt.name }); usedNames.push(rt.name); }
      }
      if (!transitions.length) {
        var fiSample = [];
        for (var fi = 0; fi < installedTr.length; fi++) {
          if (/impact/i.test(installedTr[fi])) fiSample.push(installedTr[fi]);
        }
        if (/impact/i.test(namesPipe) && !fiSample.length) {
          return fail("انتقالات FilmImpact غير ظاهرة داخل Premiere Pro 2024 حالياً. تأكد من تثبيت FilmImpact في مسار بلجنات بريمير (Program Files\\Adobe\\Common\\Plug-ins\\7.0\\MediaCore) ثم أعد تشغيل بريمير.");
        }
        return fail("الانتقال غير موجود في نسخة بريمير الحالية: " + namesPipe + (fiSample.length ? (" | المتاح من FilmImpact: " + fiSample.slice(0, 6).join(", ")) : ""));
      }

      var cov = (typeof coverageRatio === "number" && coverageRatio > 0 && coverageRatio <= 1) ? coverageRatio : 1.0;
      function buildSelectionMask(total) {
        var mask = [];
        for (var k = 0; k < total; k++) mask.push(true);
        if (cov >= 0.99 || total <= 1) return mask;
        var keep = Math.max(1, Math.round(total * cov));
        var idxs = [];
        for (var m = 0; m < total; m++) { mask[m] = false; idxs.push(m); }
        for (var s = idxs.length - 1; s > 0; s--) {
          var r = Math.floor(Math.random() * (s + 1));
          var tmp = idxs[s]; idxs[s] = idxs[r]; idxs[r] = tmp;
        }
        for (var j = 0; j < keep; j++) mask[idxs[j]] = true;
        return mask;
      }

      var titleOnly = !!onlyTitleCuts;
      var titleAnchors = titleOnly ? collectTitleAnchorTimes(seq, trackIdx >= 0 ? trackIdx : 0) : [];
      if (titleOnly && !titleAnchors.length) {
        return fail("لم يتم العثور على عناوين (Titles) في التراكات العلوية أو علامات (Markers) في التايم لاين.");
      }

      var cachedAdj = findAdjustmentItem(app.project.rootItem);
      var added = 0, failed = 0, skipped = 0, mix = 0, v, i, qt, lastMlErr = "";
      var placedCuts = [];
      for (v = 0; v < seq.videoTracks.numTracks; v++) {
        if (trackIdx >= 0 && v !== trackIdx) continue;
        if (titleOnly && trackIdx < 0 && v > 0) continue; // Default to V1 for title cuts when All tracks selected
        var domTrack = seq.videoTracks[v];
        if (domTrack.isLocked && domTrack.isLocked()) continue;

        // If titleOnly, auto-razor any title start that doesn't already have a cut within +/- 1.5s
        if (titleOnly && titleAnchors.length) {
          var existingCuts = [];
          for (var d0 = 1; d0 < domTrack.clips.numItems; d0++) {
            var pe0 = Number(domTrack.clips[d0 - 1].end.seconds);
            var cs0 = Number(domTrack.clips[d0].start.seconds);
            if (Math.abs(cs0 - pe0) < 0.06) existingCuts.push(cs0);
          }
          for (var ta = 0; ta < titleAnchors.length; ta++) {
            if (!isNearAnyAnchor(titleAnchors[ta], existingCuts, 1.5)) {
              try {
                var tcR = framesToTc(Math.round(titleAnchors[ta] * fps), fps);
                qeSeq.getVideoTrackAt(v).razor(tcR);
              } catch (_) {}
            }
          }
        }

        var cuts = [];
        var numClips = domTrack.clips.numItems;
        for (var d = 1; d < numClips; d++) {
          var prevEnd = Number(domTrack.clips[d - 1].end.seconds);
          var curStart = Number(domTrack.clips[d].start.seconds);
          if (Math.abs(curStart - prevEnd) < 0.06) {
            if (!titleOnly || isNearAnyAnchor(curStart, titleAnchors, 1.5)) {
              cuts.push({ sec: curStart, idxA: d - 1, idxB: d });
            }
          }
        }
        var hasOnlyMl = true;
        for (var ti = 0; ti < transitions.length; ti++) { if (transitions[ti].kind !== "ml") { hasOnlyMl = false; break; } }

        if (hasOnlyMl) {
          var mlMask = buildSelectionMask(cuts.length);
          for (var ci = 0; ci < cuts.length; ci++) {
            if (!mlMask[ci]) { skipped++; continue; }
            var choice = transitions[mix % transitions.length];
            mix++;
            var resMl = applyProceduralTransitionAtCut(seq, qeSeq, v, cuts[ci].sec, durSec, choice.name, cachedAdj, cuts[ci].idxA, cuts[ci].idxB);
            if (resMl.ok) { added++; placedCuts.push({ sec: cuts[ci].sec, name: choice.name }); }
            else { failed++; lastMlErr = resMl.err; }
          }
        } else {
          qt = qeSeq.getVideoTrackAt(v);
          var pairs = [];
          for (i = qt.numItems - 1; i >= 1; i--) {
            var cItem = qt.getItemAt(i), pItem = qt.getItemAt(i - 1);
            if (qeItemKind(cItem) === "Clip" && qeItemKind(pItem) === "Clip") {
              var cSec = 0;
              try { cSec = Number(cItem.start.secs); } catch (_) { cSec = 0; }
              if (!titleOnly || isNearAnyAnchor(cSec, titleAnchors, 1.5)) {
                pairs.push({ idx: i, sec: cSec });
              }
            }
          }
          var natMask = buildSelectionMask(pairs.length);
          for (var pi = 0; pi < pairs.length; pi++) {
            if (!natMask[pi]) { skipped++; continue; }
            var cur = qt.getItemAt(pairs[pi].idx);
            var tChoice = transitions[mix % transitions.length];
            mix++;
            if (tChoice.kind === "ml") {
              var cutIdx = Math.min(cuts.length - 1, Math.max(0, cuts.length - 1 - pi));
              var resM2 = (cuts.length > 0) ? applyProceduralTransitionAtCut(seq, qeSeq, v, cuts[cutIdx].sec, durSec, tChoice.name, cachedAdj, cuts[cutIdx].idxA, cuts[cutIdx].idxB) : { ok: false, err: "No cut time." };
              if (resM2.ok) { added++; placedCuts.push({ sec: cuts[cutIdx].sec, name: tChoice.name }); }
              else { failed++; lastMlErr = resM2.err; }
            } else {
              var prevIt = qt.getItemAt(pairs[pi].idx - 1);
              if (tryAddTransition(qt, cur, tChoice.tr, frames, fps, prevIt)) {
                added++;
                placedCuts.push({ sec: pairs[pi].sec, name: tChoice.name });
              } else failed++;
            }
          }
        }
      }
      if (added === 0 && lastMlErr) return fail(lastMlErr);

      var audioAdded = 0;
      if (withAudio) {
        var aStyle = String(audioStyle || "Constant Power");
        var aFrames = Math.max(2, Math.round(Number(audioDurSec || durSec || 0.4) * fps));
        var aTrIdx = (typeof audioTrackIdx === "number" && !isNaN(audioTrackIdx)) ? audioTrackIdx : trackIdx;
        var at = qe.project.getAudioTransitionByName(aStyle) || qe.project.getAudioTransitionByName("Constant Power");
        if (at) {
          for (var a = 0; a < seq.audioTracks.numTracks; a++) {
            if (aTrIdx >= 0 && a !== aTrIdx) continue;
            var qat = qeSeq.getAudioTrackAt(a);
            for (i = qat.numItems - 1; i >= 1; i--) {
              var c2 = qat.getItemAt(i), p2 = qat.getItemAt(i - 1);
              if (qeItemKind(c2) === "Clip" && qeItemKind(p2) === "Clip") {
                if (tryAddTransition(qat, c2, at, aFrames, fps, p2)) audioAdded++;
              }
            }
          }
        }
      }

      if (added === 0 && failed === 0) return fail("لا توجد تقطيعات متلامسة على التراك المختار — جرّب اختيار V1 أو All tracks.");
      return ok({ added: added, failed: failed, audioAdded: audioAdded, durationFrames: frames, used: usedNames, placedCuts: placedCuts });
    } catch (e) {
      return fail("addTransitionsBetweenCuts error: " + e.toString());
    }
  }

  // ---------------------------------------------------------------------
  // Smart Mirror Handles (Zero-Leak Cuts) & Standalone Audio Crossfades
  // ---------------------------------------------------------------------
  function getCutEdgeSpecs(trackIdx, durSec, coverageRatio, onlyTitleCuts) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      var fps = getFps(seq);
      var seqW = Number(seq.frameSizeHorizontal) || 1920;
      var seqH = Number(seq.frameSizeVertical) || 1080;
      var titleOnly = !!onlyTitleCuts;
      var titleAnchors = titleOnly ? collectTitleAnchorTimes(seq, trackIdx >= 0 ? trackIdx : 0) : [];
      var cov = (typeof coverageRatio === "number" && coverageRatio > 0 && coverageRatio <= 1) ? coverageRatio : 1.0;
      var cuts = [];
      for (var v = 0; v < seq.videoTracks.numTracks; v++) {
        if (trackIdx >= 0 && v !== trackIdx) continue;
        if (titleOnly && trackIdx < 0 && v > 0) continue;
        var vt = seq.videoTracks[v];
        var numClips = vt.clips.numItems;
        for (var d = 1; d < numClips; d++) {
          var clA = vt.clips[d - 1];
          var clB = vt.clips[d];
          var endA = Number(clA.end.seconds) || 0;
          var startB = Number(clB.start.seconds) || 0;
          if (Math.abs(startB - endA) >= 0.06) continue;
          if (titleOnly && !isNearAnyAnchor(startB, titleAnchors, 1.5)) continue;
          var mpA = "", mpB = "";
          try { if (clA.projectItem && clA.projectItem.getMediaPath) mpA = String(clA.projectItem.getMediaPath() || ""); } catch (_) {}
          try { if (clB.projectItem && clB.projectItem.getMediaPath) mpB = String(clB.projectItem.getMediaPath() || ""); } catch (_) {}
          if (!mpA || !mpB) continue;
          var startA = Number(clA.start.seconds) || 0;
          var endB = Number(clB.end.seconds) || 0;
          cuts.push({
            trackIndex: v,
            cutSec: startB,
            clipA: {
              mediaPath: mpA,
              startSec: startA,
              endSec: endA,
              durSec: Math.max(0.04, endA - startA),
              inPointSec: Number(clA.inPoint.seconds) || 0,
              outPointSec: Number(clA.outPoint.seconds) || 0
            },
            clipB: {
              mediaPath: mpB,
              startSec: startB,
              endSec: endB,
              durSec: Math.max(0.04, endB - startB),
              inPointSec: Number(clB.inPoint.seconds) || 0,
              outPointSec: Number(clB.outPoint.seconds) || 0
            }
          });
        }
      }
      if (!cuts.length) return fail("لا توجد تقطيعات متلامسة على التراك المختار.");
      if (cov < 0.99 && cuts.length > 1) {
        var keep = Math.max(1, Math.round(cuts.length * cov));
        var step = cuts.length / keep;
        var picked = [];
        for (var k = 0; k < keep; k++) {
          picked.push(cuts[Math.min(cuts.length - 1, Math.floor(k * step))]);
        }
        cuts = picked;
      }
      return ok({ cuts: cuts, fps: fps, seqW: seqW, seqH: seqH });
    } catch (e) {
      return fail("getCutEdgeSpecs error: " + e.toString());
    }
  }

  function replaceEdgeWithMirrorClip(filePath, targetTrackIndex, timelineStartSec, mediaInSec, mediaOutSec) {
    try {
      if (!app.project) return fail("No active project.");
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      var f = new File(filePath);
      if (!f.exists) return fail("Edge file not found: " + filePath);

      var bin = getOrCreateMediaLabBinForPath(filePath, "Transitions");
      var item = importAndFindItem(bin, filePath);
      if (!item) return fail("Failed to import edge clip.");

      var TICKS_PER_SEC = 254016000000;
      var inTicks = String(Math.max(0, Math.round(Number(mediaInSec || 0) * TICKS_PER_SEC)));
      var outTicks = String(Math.max(1, Math.round(Number(mediaOutSec || 0.5) * TICKS_PER_SEC)));
      try { item.setInPoint(inTicks, 4); } catch (_) { try { item.setInPoint(inTicks, 1); } catch (_2) {} }
      try { item.setOutPoint(outTicks, 4); } catch (_) { try { item.setOutPoint(outTicks, 1); } catch (_2) {} }

      var t = new Time();
      t.seconds = Math.max(0, Number(timelineStartSec) || 0);
      var idx = typeof targetTrackIndex === "number" && targetTrackIndex >= 0 ? targetTrackIndex : 0;
      var safeIdx = ensureVideoTrack(seq, idx);
      if (seq.videoTracks[safeIdx].overwriteClip(item, t) === false) {
        return fail("Premiere could not place mirror edge clip.");
      }
      return ok({ placed: true, trackIndex: safeIdx, timeSec: t.seconds });
    } catch (e) {
      return fail("replaceEdgeWithMirrorClip error: " + e.toString());
    }
  }

  function addAudioTransitionsBetweenCuts(styleName, durSec, audioTrackIdx, coverageRatio) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      app.enableQE();
      var qeSeq = qe.project.getActiveSequence();
      if (!qeSeq) return fail("QE active sequence unavailable.");
      var fps = getFps(seq);
      var frames = Math.max(2, Math.round(Number(durSec || 0.4) * fps));
      var style = String(styleName || "Constant Power");
      var at = qe.project.getAudioTransitionByName(style) || qe.project.getAudioTransitionByName("Constant Power");
      if (!at) return fail("Audio transition not found: " + style);

      var cov = (typeof coverageRatio === "number" && coverageRatio > 0 && coverageRatio <= 1) ? coverageRatio : 1.0;
      var added = 0, failed = 0;
      for (var a = 0; a < seq.audioTracks.numTracks; a++) {
        if (audioTrackIdx >= 0 && a !== audioTrackIdx) continue;
        var qat = qeSeq.getAudioTrackAt(a);
        if (!qat) continue;
        var pairs = [];
        for (var i = qat.numItems - 1; i >= 1; i--) {
          var c2 = qat.getItemAt(i), p2 = qat.getItemAt(i - 1);
          if (qeItemKind(c2) === "Clip" && qeItemKind(p2) === "Clip") pairs.push(i);
        }
        var keep = cov >= 0.99 ? pairs.length : Math.max(1, Math.round(pairs.length * cov));
        var step = pairs.length / Math.max(1, keep);
        for (var k = 0; k < keep && k < pairs.length; k++) {
          var idxP = pairs[Math.min(pairs.length - 1, Math.floor(k * step))];
          var cur = qat.getItemAt(idxP), prev = qat.getItemAt(idxP - 1);
          if (tryAddTransition(qat, cur, at, frames, fps, prev)) added++; else failed++;
        }
      }
      if (added === 0 && failed === 0) return fail("لا توجد مقاطع صوت متلامسة على التراك المختار.");
      return ok({ added: added, failed: failed, style: style, durationFrames: frames });
    } catch (e) {
      return fail("addAudioTransitionsBetweenCuts error: " + e.toString());
    }
  }

  // ---------------------------------------------------------------------
  // Auto zoom (Ken Burns) on still images
  // ---------------------------------------------------------------------
  function autoZoomImages(zoomPct, driftPct, trackIdx, randomMode) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      var pct = Math.max(104, Math.min(250, Number(zoomPct) || 115));
      var reqDrift = Math.max(0, Math.min(15, Number(driftPct) || 3));
      var useRandom = (randomMode !== false);
      var idx = 0, done = 0, skipped = 0;

      var hasAnyStill = false, hasAnySelected = false;
      for (var v0 = 0; v0 < seq.videoTracks.numTracks; v0++) {
        if (trackIdx >= 0 && v0 !== trackIdx) continue;
        var vt0 = seq.videoTracks[v0];
        if (vt0.isLocked && vt0.isLocked()) continue;
        for (var c0 = 0; c0 < vt0.clips.numItems; c0++) {
          var cl0 = vt0.clips[c0];
          if (isStillClip(cl0)) hasAnyStill = true;
          if (cl0.isSelected && cl0.isSelected()) hasAnySelected = true;
        }
      }

      for (var v = 0; v < seq.videoTracks.numTracks; v++) {
        if (trackIdx >= 0 && v !== trackIdx) continue;
        var vt = seq.videoTracks[v];
        if (vt.isLocked && vt.isLocked()) continue;
        for (var c = 0; c < vt.clips.numItems; c++) {
          var clip = vt.clips[c];
          var cNm = String(clip.name || "");
          if (/^(ML_TR_|gfx_|hl_|lower-|title-)/i.test(cNm)) continue;
          if (hasAnyStill) {
            if (!isStillClip(clip)) continue;
          } else if (hasAnySelected) {
            if (!clip.isSelected()) continue;
          } else if (trackIdx < 0 && v > 1) {
            // In All-Tracks fallback with no stills & no selection, only zoom main footage tracks V1/V2
            continue;
          }
          var props = findMotionProps(clip, false);
          if (!props || !props.scale) { skipped++; continue; }
          var t0 = Number(clip.inPoint.seconds), t1 = Number(clip.outPoint.seconds);
          if (t1 - t0 < 0.2) {
            t0 = 0;
            t1 = Math.max(0.5, Number(clip.end.seconds) - Number(clip.start.seconds));
          }

          // Preserve original unzoomed base scale if re-running on already zoomed clip
          var base = 100;
          try {
            if (props.scale.isTimeVarying()) {
              var oldKeys = props.scale.getKeys();
              if (oldKeys && oldKeys.length > 0) {
                var minS = Number(props.scale.getValueAtKey(oldKeys[0]));
                for (var okI = 1; okI < oldKeys.length; okI++) {
                  var kvS = Number(props.scale.getValueAtKey(oldKeys[okI]));
                  if (!isNaN(kvS) && kvS > 0 && kvS < minS) minS = kvS;
                }
                if (!isNaN(minS) && minS > 0) base = minS;
              }
              props.scale.setTimeVarying(false);
              props.scale.setValue(base, true);
            } else {
              base = Number(props.scale.getValue());
              if (!(base > 0) || isNaN(base)) base = 100;
            }
          } catch (ec1) { base = 100; }
          try {
            if (props.pos && props.pos.isTimeVarying()) {
              props.pos.setTimeVarying(false);
              props.pos.setValue([0.5, 0.5], true);
            }
          } catch (ec2) {}

          // Randomize zoom amount slightly (+-4%) and direction when randomMode is enabled
          var clipPct = useRandom ? Math.max(106, pct + (Math.random() * 8 - 4)) : pct;
          var target = base * clipPct / 100;
          var zoomIn = useRandom ? (Math.random() >= 0.45) : (idx % 2 === 0);
          var a = zoomIn ? base : target;
          var b = zoomIn ? target : base;

          var okS = setKf(props.scale, t0, a) && setKf(props.scale, t1, b);
          if (!okS) { skipped++; continue; }

          // ZERO-BLACK-BARS MATH with random 2D drift (left/right/up/down)
          if (props.pos && reqDrift > 0) {
            try {
              var pv = props.pos.getValue();
              var px = (pv && pv.length >= 2) ? Number(pv[0]) : 0.5;
              var py = (pv && pv.length >= 2) ? Number(pv[1]) : 0.5;
              if (isNaN(px)) px = 0.5;
              if (isNaN(py)) py = 0.5;
              var unitX = (px > 2) ? (px * 2) : 1;
              var unitY = (py > 2) ? (py * 2) : 1;
              var centerPos = [px, py];
              var maxSafeRatio = ((clipPct - 100) / 100) * 0.35;
              var actualRatio = Math.min(reqDrift / 100, maxSafeRatio);
              var dirX = useRandom ? (Math.random() >= 0.5 ? 1 : -1) : ((idx % 4 < 2) ? 1 : -1);
              var dirY = useRandom ? (Math.random() < 0.33 ? 1 : (Math.random() < 0.5 ? -1 : 0)) : 0;
              var shiftedPos = [px + (actualRatio * unitX * dirX), py + (actualRatio * 0.6 * unitY * dirY)];
              var posA = zoomIn ? centerPos : shiftedPos;
              var posB = zoomIn ? shiftedPos : centerPos;
              setKf(props.pos, t0, posA);
              setKf(props.pos, t1, posB);
            } catch (e2) {}
          }
          idx++;
          done++;
        }
      }
      if (done === 0) return fail(skipped ? "تم العثور على صور لكن تعذر تحريكها." : "لا توجد صور (PNG/JPG/WEBP) على التايم لاين في التراك المحدد.");
      return ok({ animated: done, skipped: skipped, randomMode: useRandom });
    } catch (e) {
      return fail("autoZoomImages error: " + e.toString());
    }
  }

  function removeAllAutoZoom(trackIdx) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      var cleared = 0;
      for (var v = 0; v < seq.videoTracks.numTracks; v++) {
        if (trackIdx >= 0 && v !== trackIdx) continue;
        var vt = seq.videoTracks[v];
        for (var c = 0; c < vt.clips.numItems; c++) {
          var clip = vt.clips[c];
          var props = findMotionProps(clip, false);
          if (!props) continue;
          var touched = false;
          try {
            if (props.scale && props.scale.isTimeVarying()) {
              var restoreScale = 100;
              try {
                var keys = props.scale.getKeys();
                if (keys && keys.length > 0) {
                  var minV = Number(props.scale.getValueAtKey(keys[0]));
                  for (var k = 1; k < keys.length; k++) {
                    var kv = Number(props.scale.getValueAtKey(keys[k]));
                    if (!isNaN(kv) && kv > 0 && kv < minV) minV = kv;
                  }
                  if (!isNaN(minV) && minV > 0) restoreScale = minV;
                }
              } catch (ek) {}
              props.scale.setTimeVarying(false);
              props.scale.setValue(restoreScale, true);
              touched = true;
            }
          } catch (e1) {}
          try {
            if (props.pos && props.pos.isTimeVarying()) {
              props.pos.setTimeVarying(false);
              props.pos.setValue([0.5, 0.5], true);
              touched = true;
            }
          } catch (e2) {}
          if (touched) cleared++;
        }
      }
      return ok({ cleared: cleared });
    } catch (e) {
      return fail("removeAllAutoZoom error: " + e.toString());
    }
  }

  function getCutTimes(trackIdx) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence open.");
      var ti = (typeof trackIdx === "number" && trackIdx >= 0) ? trackIdx : 0;
      if (ti >= seq.videoTracks.numTracks) return fail("تراك الفيديو V" + (ti + 1) + " غير موجود.");
      var vt = seq.videoTracks[ti], fps = getFps(seq), tol = Math.max(0.06, 1.6 / fps), times = [];
      for (var i = 1; i < vt.clips.numItems; i++) {
        var prev = vt.clips[i - 1], cur = vt.clips[i];
        if (Math.abs(Number(cur.start.seconds) - Number(prev.end.seconds)) <= tol) times.push(Number(cur.start.seconds));
      }
      return ok({ times: times, track: ti });
    } catch (e) {
      return fail("getCutTimes error: " + e.toString());
    }
  }

  function checkOverlayTrack(seq, overlayTrack) {
    var safe = ensureVideoTrack(seq, overlayTrack);
    if (safe !== overlayTrack || safe < 0 || safe >= seq.videoTracks.numTracks) {
      return "تراك الانتقالات V" + (overlayTrack + 1) + " غير موجود. أضف تراك فيديو فاضي فوق الكليبات في بريمير (مثلاً V" + (overlayTrack + 1) + ") ثم أعد المحاولة.";
    }
    var track = seq.videoTracks[safe];
    if (track.isLocked && track.isLocked()) return "تراك الانتقالات مقفول.";
    return null;
  }

  function hasRoom(track, start, duration, ignore) {
    for (var i=0; i<track.clips.numItems; i++) {
      var clip=track.clips[i];
      if (clip !== ignore && Number(clip.start.seconds) < start+duration-0.001 && Number(clip.end.seconds) > start+0.001) return false;
    }
    return true;
  }

  function placeOverlay(filePath, overlayTrack, timeSec) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence open.");
      var bad = checkOverlayTrack(seq, overlayTrack);
      if (bad) return fail(bad);
      var f = new File(filePath);
      if (!f.exists) return fail("File does not exist: " + filePath);
      var bin = getOrCreateMediaLabBinForPath(filePath, "Transitions");
      var item = importAndFindItem(bin, filePath);
      if (!item) return fail("Could not import overlay: " + filePath);
      var t = new Time();
      t.seconds = Math.max(0, Number(timeSec) || 0);
      if (!hasRoom(seq.videoTracks[overlayTrack],t.seconds,mediaLength(item))) return fail("يوجد كليب في موضع الانتقال. اختر تراكاً فارغاً.");
      if (seq.videoTracks[overlayTrack].overwriteClip(item, t) === false) return fail("Premiere rejected the overlay.");
      return ok({ placed: 1, trackIndex: overlayTrack, timeSec: t.seconds });
    } catch (e) {
      return fail("placeOverlay error: " + e.toString());
    }
  }

  function placeOverlaysAtCuts(filesPipe, overlayTrack, baseTrack, durSec, coverageRatio) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence open.");
      var bad = checkOverlayTrack(seq, overlayTrack);
      if (bad) return fail(bad);
      if (overlayTrack <= baseTrack) return fail("تراك الانتقالات لازم يكون فوق تراك الفيديو مش نفس التراك.");
      var vtBase = seq.videoTracks[baseTrack];
      if (!vtBase) return fail("تراك الفيديو V" + (baseTrack + 1) + " غير موجود.");
      var fps = getFps(seq), tol = Math.max(0.06, 1.6 / fps), cuts = [];
      for (var c = 1; c < vtBase.clips.numItems; c++) {
        if (Math.abs(Number(vtBase.clips[c].start.seconds) - Number(vtBase.clips[c - 1].end.seconds)) <= tol) {
          cuts.push(Number(vtBase.clips[c].start.seconds));
        }
      }
      if (!cuts.length) return fail("لم يتم العثور على تقطيعات متلامسة على V" + (baseTrack + 1) + ".");

      var cov = (typeof coverageRatio === "number" && coverageRatio > 0 && coverageRatio <= 1) ? coverageRatio : 1.0;
      var selectedCuts = cuts;
      if (cov < 0.99 && cuts.length > 1) {
        var keep = Math.max(1, Math.round(cuts.length * cov));
        var idxs = [];
        for (var k = 0; k < cuts.length; k++) idxs.push(k);
        for (var s = idxs.length - 1; s > 0; s--) {
          var r = Math.floor(Math.random() * (s + 1));
          var tmp = idxs[s]; idxs[s] = idxs[r]; idxs[r] = tmp;
        }
        var pick = {};
        for (var j = 0; j < keep; j++) pick[idxs[j]] = true;
        selectedCuts = [];
        for (var m = 0; m < cuts.length; m++) { if (pick[m]) selectedCuts.push(cuts[m]); }
      }

      var paths = String(filesPipe).split("|"), items = [], i;
      for (i = 0; i < paths.length; i++) {
        var fp = paths[i];
        if (!fp) continue;
        var f = new File(fp);
        if (!f.exists) return fail("File does not exist: " + fp);
        var bin = getOrCreateMediaLabBinForPath(fp, "Transitions");
        var it = importAndFindItem(bin, fp);
        if (!it) return fail("Could not import " + fp);
        items.push(it);
      }
      if (!items.length) return fail("No overlay files provided.");

      var half = Number(durSec) / 2, placed = 0, vt = seq.videoTracks[overlayTrack];
      for (i = 0; i < selectedCuts.length; i++) {
        var t = new Time();
        t.seconds = Math.max(0, selectedCuts[i] - half);
        if (!hasRoom(vt,Number(t.seconds),Number(durSec))) continue;
        try { if (vt.overwriteClip(items[i % items.length],t) !== false) placed++; } catch (e1) {}
      }
      if (!placed) return fail("لم يتم إدراج انتقالات. تحقق من التراك واختر مساحة فارغة.");
      return ok({ placed: placed, cuts: cuts.length, skipped: cuts.length - placed, styles: items.length, overlayTrack: overlayTrack });
    } catch (e) {
      return fail("placeOverlaysAtCuts error: " + e.toString());
    }
  }

  function replaceSelectedWithFile(filePath, trimDurSec, fadeOut) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence open.");
      var f = new File(filePath);
      if (!f.exists) return fail("File does not exist: " + filePath);
      var found = null, ti = -1, v, c;
      for (v = seq.videoTracks.numTracks - 1; v >= 0 && !found; v--) {
        var vt = seq.videoTracks[v];
        for (c = 0; c < vt.clips.numItems; c++) {
          if (vt.clips[c].isSelected()) { found = vt.clips[c]; ti = v; break; }
        }
      }
      if (!found) return fail("حدد كليب القالب على التايم لاين أولاً قبل الضغط على تعديل.");
      var startSec = Number(found.start.seconds);
      var bin = getOrCreateMediaLabBinForPath(filePath, "Titles");
      var item = importAndFindItem(bin, filePath);
      if (!item) return fail("Imported file not found in MediaLab AI Studio bin.");
      var track = seq.videoTracks[ti];
      if (track.isLocked && track.isLocked()) return fail("تراك العنوان مقفول.");
      if (Number(trimDurSec) > 0) setItemTrimRangeES3(item, Number(trimDurSec));
      var newLen = Number(trimDurSec) > 0 ? Number(trimDurSec) : mediaLength(item);
      var maxEndBeforeNext = -1;
      for (var nc = 0; nc < track.clips.numItems; nc++) {
        var other = track.clips[nc];
        if (other === found) continue;
        var oStart = Number(other.start.seconds);
        var oEnd = Number(other.end.seconds);
        if (oStart >= startSec - 0.002) {
          if (maxEndBeforeNext < 0 || oStart < maxEndBeforeNext) maxEndBeforeNext = oStart;
        }
      }
      if (!hasRoom(track, startSec, newLen, found)) {
        // If there is at least 0.35s before the next clip, place and trim to avoid overlap; otherwise move up to the next free video track
        var availRoom = maxEndBeforeNext > 0 ? (maxEndBeforeNext - startSec - 0.04) : newLen;
        if (availRoom < 0.35) {
          var moved = false;
          for (var altTi = ti + 1; altTi < seq.videoTracks.numTracks; altTi++) {
            var altTr = seq.videoTracks[altTi];
            if (altTr.isLocked && altTr.isLocked()) continue;
            if (hasRoom(altTr, startSec, newLen, null)) {
              track = altTr; ti = altTi; moved = true; break;
            }
          }
          if (!moved) return fail("لا توجد مساحة فارغة على المسار أو المسارات الأعلى.");
        }
      }
      var oldEnd = Number(found.end.seconds);
      var original = found.projectItem;
      var t = new Time(); t.seconds = startSec;
      if (track.overwriteClip(item, t) === false) return fail("Premiere rejected the replacement.");
      if (maxEndBeforeNext > 0 && maxEndBeforeNext - startSec >= 0.35) {
        for (var tc = 0; tc < track.clips.numItems; tc++) {
          var placed = track.clips[tc];
          if (placed.projectItem && placed.projectItem.nodeId === item.nodeId && Math.abs(Number(placed.start.seconds) - startSec) < 0.02) {
            if (Number(placed.end.seconds) > maxEndBeforeNext - 0.02) {
              var nt = new Time(); nt.seconds = maxEndBeforeNext - 0.04;
              try { placed.end = nt; } catch (_) {}
            }
            break;
          }
        }
      }
      // A shorter overwrite can leave the old title tail. Remove only that exact remainder.
      var replacedEnd = -1;
      for (var rr=0; rr<track.clips.numItems; rr++) {
        var ins = track.clips[rr];
        if (ins.projectItem && ins.projectItem.nodeId === item.nodeId && Math.abs(Number(ins.start.seconds)-startSec)<0.002) {
          replacedEnd = Number(ins.end.seconds); break;
        }
      }
      if (original && original.nodeId && replacedEnd > startSec && replacedEnd < oldEnd - 0.001) {
        for (var r=0; r<track.clips.numItems; r++) {
          var rem = track.clips[r];
          if (rem.projectItem && rem.projectItem.nodeId === original.nodeId && Math.abs(Number(rem.start.seconds)-replacedEnd)<0.002 && Math.abs(Number(rem.end.seconds)-oldEnd)<0.002) {
            rem.remove(false,false); break;
          }
        }
      }
      if (fadeOut) applyTailFadeOutES3(seq, ti, startSec, 0.3);
      return ok({ replaced: true, trackIndex: ti, timeSec: startSec });
    } catch (e) {
      return fail("replaceSelectedWithFile error: " + e.toString());
    }
  }

  // ---------------------------------------------------------------------
  // Effects on selected clips
  // ---------------------------------------------------------------------
  function applyEffectToSelected(effectName) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      app.enableQE();
      var qeSeq = qe.project.getActiveSequence();
      var fx = qe.project.getVideoEffectByName(String(effectName));
      if (!fx) return fail("Effect not found in this Premiere version: " + effectName);
      var applied = 0;
      for (var v = 0; v < seq.videoTracks.numTracks; v++) {
        var vt = seq.videoTracks[v];
        for (var c = 0; c < vt.clips.numItems; c++) {
          if (!vt.clips[c].isSelected()) continue;
          var qc = qeClipForDomIndex(qeSeq.getVideoTrackAt(v), c);
          if (!qc) continue;
          try { qc.addVideoEffect(fx); applied++; } catch (e) {}
        }
      }
      if (!applied) return fail("Select at least one video clip first.");
      return ok({ applied: applied, effect: effectName });
    } catch (e) {
      return fail("applyEffectToSelected error: " + e.toString());
    }
  }

  // ---------------------------------------------------------------------
  // Pro zoom on an Adjustment Layer placed on the track above
  // ---------------------------------------------------------------------
  function findAdjustmentItem(container) {
    for (var i = 0; i < container.children.numItems; i++) {
      var it = container.children[i];
      if (it.type === ProjectItemType.BIN) {
        var f = findAdjustmentItem(it);
        if (f) return f;
      } else if (/^adjustment layer/i.test(String(it.name))) {
        return it;
      }
    }
    return null;
  }

  function addAdjustmentLayerZoom(scalePct, posX, posY, durationSec, easeType, trackIdx) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      var item = findAdjustmentItem(app.project.rootItem);
      if (!item) return fail("No Adjustment Layer in the project. Create one once (Project panel > New Item > Adjustment Layer) then retry.");

      var baseTrack = (typeof trackIdx === "number" && trackIdx >= 0) ? trackIdx : 0;
      var target = baseTrack + 1;
      if (target >= seq.videoTracks.numTracks) return fail("Add an empty video track above V" + (baseTrack + 1) + " first.");

      var dur = Number(durationSec) || 2.5;
      var playTime = seq.getPlayerPosition();
      var ps = Number(playTime.seconds);
      seq.videoTracks[target].overwriteClip(item, playTime);

      var tTrack = seq.videoTracks[target];
      var newClip = null, newIdx = -1;
      for (var c = 0; c < tTrack.clips.numItems; c++) {
        if (Math.abs(Number(tTrack.clips[c].start.seconds) - ps) < 0.05) { newClip = tTrack.clips[c]; newIdx = c; break; }
      }
      if (!newClip) return fail("Adjustment Layer was not inserted.");
      try {
        var endT = new Time();
        endT.seconds = ps + dur;
        newClip.end = endT;
      } catch (e0) {}

      app.enableQE();
      var qeSeq = qe.project.getActiveSequence();
      var fx = qe.project.getVideoEffectByName("Transform");
      if (!fx) return fail("Transform effect not found.");
      var qc = qeClipForDomIndex(qeSeq.getVideoTrackAt(target), newIdx);
      if (!qc) return fail("Could not access the adjustment clip via QE.");
      qc.addVideoEffect(fx);

      var props = findMotionProps(tTrack.clips[newIdx], true);
      if (!props || !props.scale) return fail("Transform effect was not added to the adjustment layer.");

      var o = Number(tTrack.clips[newIdx].inPoint.seconds);
      var rampIn = easeType === "fast" ? 0.25 : (easeType === "gentle" ? 0.75 : 0.45);
      var hold = o + Math.max(rampIn * 2, dur - rampIn);
      var endK = o + dur;
      var tgt = Number(scalePct) || 135;

      props.scale.setTimeVarying(true);
      props.scale.addKey(o);            props.scale.setValueAtKey(o, 100, true);
      props.scale.addKey(o + rampIn);   props.scale.setValueAtKey(o + rampIn, tgt, true);
      props.scale.addKey(hold);         props.scale.setValueAtKey(hold, tgt, true);
      props.scale.addKey(endK);         props.scale.setValueAtKey(endK, 100, true);
      try {
        props.scale.setInterpolationTypeAtKey(o, 5, true);
        props.scale.setInterpolationTypeAtKey(o + rampIn, 5, true);
        props.scale.setInterpolationTypeAtKey(hold, 5, true);
        props.scale.setInterpolationTypeAtKey(endK, 5, true);
      } catch (e1) {}

      if (props.pos && typeof posX === "number" && typeof posY === "number") {
        var cx = 0.5, cy = 0.5;
        try { var pv = props.pos.getValue(); if (Number(pv[0]) > 2) { cx = Number(pv[0]); cy = Number(pv[1]); } } catch (e3) {}
        var big = cx > 2;
        var tx = big ? cx * 2 * posX : posX, ty = big ? cy * 2 * posY : posY;
        props.pos.setTimeVarying(true);
        props.pos.addKey(o);           props.pos.setValueAtKey(o, [cx, cy], true);
        props.pos.addKey(o + rampIn);  props.pos.setValueAtKey(o + rampIn, [tx, ty], true);
        props.pos.addKey(hold);        props.pos.setValueAtKey(hold, [tx, ty], true);
        props.pos.addKey(endK);        props.pos.setValueAtKey(endK, [cx, cy], true);
      }
      return ok({ applied: true, mode: "adjustmentLayer", trackIndex: target, scale: tgt, durationSec: dur });
    } catch (e) {
      return fail("addAdjustmentLayerZoom error: " + e.toString());
    }
  }


  // ---------------------------------------------------------------------
  // Pro AI Timeline Editing Tools (v44): Full Clip, Track, Cut, Gap, Audio & Frame Support
  // ---------------------------------------------------------------------
  function getTimelineClips() {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      var vTracks = [];
      for (var v = 0; v < seq.videoTracks.numTracks; v++) {
        var vt = seq.videoTracks[v];
        var vClips = [];
        for (var c = 0; c < vt.clips.numItems; c++) {
          var cl = vt.clips[c];
          var mp = "";
          try { if (cl.projectItem) mp = cl.projectItem.getMediaPath() || ""; } catch (em) {}
          vClips.push({
            clipIndex: c,
            name: String(cl.name || ""),
            startSec: Math.round(Number(cl.start.seconds) * 1000) / 1000,
            endSec: Math.round(Number(cl.end.seconds) * 1000) / 1000,
            durationSec: Math.round((Number(cl.end.seconds) - Number(cl.start.seconds)) * 1000) / 1000,
            inPointSec: Math.round(Number(cl.inPoint.seconds) * 1000) / 1000,
            outPointSec: Math.round(Number(cl.outPoint.seconds) * 1000) / 1000,
            mediaPath: mp,
            isStill: isStillClip(cl),
            selected: !!cl.isSelected(),
            disabled: !!cl.disabled
          });
        }
        var vLocked = false, vMuted = false;
        try { vLocked = !!vt.isLocked(); } catch (el) {}
        try { vMuted = !!vt.isMuted(); } catch (emu) {}
        vTracks.push({ trackIndex: v, label: "V" + (v + 1), locked: vLocked, muted: vMuted, clips: vClips });
      }
      var aTracks = [];
      for (var a = 0; a < seq.audioTracks.numTracks; a++) {
        var at = seq.audioTracks[a];
        var aClips = [];
        for (var ac = 0; ac < at.clips.numItems; ac++) {
          var acl = at.clips[ac];
          var amp = "";
          try { if (acl.projectItem) amp = acl.projectItem.getMediaPath() || ""; } catch (eam) {}
          aClips.push({
            clipIndex: ac,
            name: String(acl.name || ""),
            startSec: Math.round(Number(acl.start.seconds) * 1000) / 1000,
            endSec: Math.round(Number(acl.end.seconds) * 1000) / 1000,
            durationSec: Math.round((Number(acl.end.seconds) - Number(acl.start.seconds)) * 1000) / 1000,
            inPointSec: Math.round(Number(acl.inPoint.seconds) * 1000) / 1000,
            outPointSec: Math.round(Number(acl.outPoint.seconds) * 1000) / 1000,
            mediaPath: amp,
            selected: !!acl.isSelected(),
            disabled: !!acl.disabled
          });
        }
        var aLocked = false, aMuted = false;
        try { aLocked = !!at.isLocked(); } catch (eal) {}
        try { aMuted = !!at.isMuted(); } catch (eamu) {}
        aTracks.push({ trackIndex: a, label: "A" + (a + 1), locked: aLocked, muted: aMuted, clips: aClips });
      }
      return ok({
        sequenceName: seq.name,
        playheadSec: Math.round(Number(seq.getPlayerPosition().seconds) * 1000) / 1000,
        durationSec: Math.round(ticksToSec(seq.end) * 1000) / 1000,
        videoTracks: vTracks,
        audioTracks: aTracks
      });
    } catch (e) {
      return fail("getTimelineClips error: " + e.toString());
    }
  }

  function setPlayhead(timeSec) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      var sec = Math.max(0, Number(timeSec) || 0);
      seq.setPlayerPosition(secToTicks(sec));
      return ok({ playheadSec: sec });
    } catch (e) {
      return fail("setPlayhead error: " + e.toString());
    }
  }

  function setTrackState(kind, trackIndex, locked, muted) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      var isAudio = (String(kind || "video").toLowerCase() === "audio");
      var tracks = isAudio ? seq.audioTracks : seq.videoTracks;
      var ti = Number(trackIndex);
      if (isNaN(ti) || ti < 0 || ti >= tracks.numTracks) return fail("Track index out of range.");
      var tr = tracks[ti];
      if (typeof locked === "boolean") tr.setLocked(locked ? 1 : 0);
      if (typeof muted === "boolean") tr.setMute(muted ? 1 : 0);
      return ok({
        kind: isAudio ? "audio" : "video",
        trackIndex: ti,
        label: (isAudio ? "A" : "V") + (ti + 1),
        locked: !!tr.isLocked(),
        muted: !!tr.isMuted()
      });
    } catch (e) {
      return fail("setTrackState error: " + e.toString());
    }
  }

  function moveClip(kind, fromTrackIndex, clipIndex, toTrackIndex, newStartSec) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      var isAudio = (String(kind || "video").toLowerCase() === "audio");
      var tracks = isAudio ? seq.audioTracks : seq.videoTracks;
      var fti = Number(fromTrackIndex);
      var ci = Number(clipIndex);
      if (fti < 0 || fti >= tracks.numTracks) return fail("Source track out of range.");
      var srcTrack = tracks[fti];
      if (ci < 0 || ci >= srcTrack.clips.numItems) return fail("Clip index out of range.");
      var clip = srcTrack.clips[ci];
      var curStart = Number(clip.start.seconds);
      var curEnd = Number(clip.end.seconds);
      var curIn = Number(clip.inPoint.seconds);
      var curOut = Number(clip.outPoint.seconds);
      var targetStart = (typeof newStartSec === "number" && !isNaN(newStartSec) && newStartSec >= 0) ? newStartSec : curStart;
      var tti = (typeof toTrackIndex === "number" && !isNaN(toTrackIndex) && toTrackIndex >= 0) ? toTrackIndex : fti;

      if (tti === fti) {
        var delta = targetStart - curStart;
        var dt = new Time();
        dt.seconds = delta;
        clip.move(dt);
        return ok({ moved: true, name: clip.name, trackIndex: tti, newStartSec: targetStart });
      }

      if (tti >= tracks.numTracks) return fail("Target track " + (isAudio ? "A" : "V") + (tti + 1) + " does not exist.");
      var pItem = clip.projectItem;
      if (!pItem) return fail("Clip has no projectItem to move across tracks.");
      var clipName = String(clip.name || "");

      var dstTrack = tracks[tti];
      if ((dstTrack.isLocked && dstTrack.isLocked()) || (srcTrack.isLocked && srcTrack.isLocked())) return fail("Track is locked.");
      if (!hasRoom(dstTrack,targetStart,curEnd-curStart)) return fail("Destination overlaps another clip.");
      var prevIn = pItem.getInPoint(), prevOut = pItem.getOutPoint();
      try {
        var tIn = new Time(); tIn.seconds = curIn;
        var tOut = new Time(); tOut.seconds = curOut;
        pItem.setInPoint(tIn.ticks, 4);
        pItem.setOutPoint(tOut.ticks, 4);
        var placeT = new Time(); placeT.seconds = targetStart;
        if (dstTrack.overwriteClip(pItem, placeT) === false) return fail("Move failed.");
      } finally {
        if (prevIn) pItem.setInPoint(prevIn.ticks, 4);
        if (prevOut) pItem.setOutPoint(prevOut.ticks, 4);
      }
      var confirmed = false;
      for (var dc=0; dc<dstTrack.clips.numItems; dc++) {
        var added = dstTrack.clips[dc];
        if (added.projectItem && added.projectItem.nodeId === pItem.nodeId && Math.abs(Number(added.start.seconds)-targetStart)<0.05) { confirmed=true; break; }
      }
      if (!confirmed) return fail("Move not confirmed. Original clip retained.");
      // Remove original clip without ripple
      clip.remove(false, false);

      return ok({ moved: true, name: clipName, fromTrack: fti, toTrack: tti, newStartSec: targetStart });
    } catch (e) {
      return fail("moveClip error: " + e.toString());
    }
  }

  function flattenVideoTracks(targetTrackIndex, sourceTracksCsv, skipOverlaps) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      var target = (typeof targetTrackIndex === "number" && targetTrackIndex >= 0) ? targetTrackIndex : 0;
      if (target >= seq.videoTracks.numTracks) return fail("Target track V" + (target + 1) + " does not exist.");
      var doSkip = (skipOverlaps !== false);

      var srcList = [];
      if (sourceTracksCsv && String(sourceTracksCsv).length > 0) {
        var parts = String(sourceTracksCsv).split(",");
        for (var p = 0; p < parts.length; p++) {
          var n = Number(parts[p]);
          if (!isNaN(n) && n >= 0 && n < seq.videoTracks.numTracks && n !== target) srcList.push(n);
        }
      } else {
        for (var v = 1; v < seq.videoTracks.numTracks; v++) {
          if (v !== target) srcList.push(v);
        }
      }

      function hasOverlapOnTarget(st, en) {
        var tTrack = seq.videoTracks[target];
        for (var k = 0; k < tTrack.clips.numItems; k++) {
          var tc = tTrack.clips[k];
          var ts = Number(tc.start.seconds), te = Number(tc.end.seconds);
          if (st < te - 0.04 && en > ts + 0.04) return true;
        }
        return false;
      }

      var moved = 0, skipped = 0;
      for (var si = 0; si < srcList.length; si++) {
        var sTrackIdx = srcList[si];
        var sTrack = seq.videoTracks[sTrackIdx];
        if (sTrack.isLocked()) continue;
        // Iterate backwards because removing shifts indices
        for (var c = sTrack.clips.numItems - 1; c >= 0; c--) {
          var cl = sTrack.clips[c];
          var st = Number(cl.start.seconds), en = Number(cl.end.seconds);
          if (doSkip && hasOverlapOnTarget(st, en)) {
            skipped++;
            continue;
          }
          var resStr = moveClip("video", sTrackIdx, c, target, st);
          if (resStr.indexOf('"ok":true') > -1) moved++;
          else skipped++;
        }
      }
      return ok({ targetTrack: "V" + (target + 1), moved: moved, skippedOverlaps: skipped });
    } catch (e) {
      return fail("flattenVideoTracks error: " + e.toString());
    }
  }

  function deleteClips(targetsJson, ripple) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      var doRipple = !!ripple;
      var targets = [];
      if (targetsJson && String(targetsJson).length > 2) {
        try { targets = eval("(" + targetsJson + ")"); } catch (ep) { targets = []; }
      }
      var deleted = 0;
      if (targets && targets.length > 0) {
        // Sort descending by clipIndex so removals don't shift remaining indices
        targets.sort(function (a, b) { return (b.clipIndex || 0) - (a.clipIndex || 0); });
        for (var i = 0; i < targets.length; i++) {
          var t = targets[i];
          var isA = (String(t.kind || "video").toLowerCase() === "audio");
          var tracks = isA ? seq.audioTracks : seq.videoTracks;
          var ti = Number(t.trackIndex), ci = Number(t.clipIndex);
          if (ti >= 0 && ti < tracks.numTracks && ci >= 0 && ci < tracks[ti].clips.numItems) {
            tracks[ti].clips[ci].remove(doRipple, doRipple);
            deleted++;
          }
        }
      } else {
        // Delete currently selected clips
        for (var v = 0; v < seq.videoTracks.numTracks; v++) {
          var vt = seq.videoTracks[v];
          if (vt.isLocked()) continue;
          for (var c = vt.clips.numItems - 1; c >= 0; c--) {
            if (vt.clips[c].isSelected()) { vt.clips[c].remove(doRipple, doRipple); deleted++; }
          }
        }
        for (var a = 0; a < seq.audioTracks.numTracks; a++) {
          var at = seq.audioTracks[a];
          if (at.isLocked()) continue;
          for (var ac = at.clips.numItems - 1; ac >= 0; ac--) {
            if (at.clips[ac].isSelected()) { at.clips[ac].remove(doRipple, doRipple); deleted++; }
          }
        }
      }
      return ok({ deleted: deleted, ripple: doRipple });
    } catch (e) {
      return fail("deleteClips error: " + e.toString());
    }
  }

  function razorCut(timesJson, trackIndex) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      app.enableQE();
      var qeSeq = qe.project.getActiveSequence();
      if (!qeSeq) return fail("QE sequence unavailable.");
      var times = [];
      try { times = eval("(" + timesJson + ")"); } catch (ep) { return fail("Invalid times JSON."); }
      if (!times || !times.length) return fail("No cut timestamps provided.");

      var fps = getFps(seq);
      function toTc(sec) {
        var totalFrames = Math.round(sec * fps);
        var f = totalFrames % Math.round(fps);
        var totalSec = Math.floor(totalFrames / Math.round(fps));
        var s = totalSec % 60;
        var m = Math.floor(totalSec / 60) % 60;
        var h = Math.floor(totalSec / 3600);
        function pad2(n) { return n < 10 ? "0" + n : String(n); }
        return pad2(h) + ":" + pad2(m) + ":" + pad2(s) + ":" + pad2(f);
      }

      var cuts = 0;
      for (var i = 0; i < times.length; i++) {
        var sec = Number(times[i]);
        if (isNaN(sec) || sec <= 0) continue;
        var tc = toTc(sec);
        if (typeof trackIndex === "number" && trackIndex >= 0 && trackIndex < seq.videoTracks.numTracks) {
          try { qeSeq.getVideoTrackAt(trackIndex).razor(tc); cuts++; } catch (e1) {}
        } else {
          try { qeSeq.razor(tc); cuts++; } catch (e2) {}
        }
      }
      return ok({ cutsMade: cuts });
    } catch (e) {
      return fail("razorCut error: " + e.toString());
    }
  }

  function trimClip(kind, trackIndex, clipIndex, newStartSec, newEndSec) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      var isA = (String(kind || "video").toLowerCase() === "audio");
      var tracks = isA ? seq.audioTracks : seq.videoTracks;
      var ti = Number(trackIndex), ci = Number(clipIndex);
      if (ti < 0 || ti >= tracks.numTracks || ci < 0 || ci >= tracks[ti].clips.numItems) {
        return fail("Clip not found.");
      }
      var cl = tracks[ti].clips[ci];
      if (typeof newStartSec === "number" && !isNaN(newStartSec) && newStartSec >= 0) {
        var oldStart = Number(cl.start.seconds);
        var oldIn = Number(cl.inPoint.seconds);
        var delta = newStartSec - oldStart;
        var tS = new Time(); tS.seconds = newStartSec;
        var tI = new Time(); tI.seconds = Math.max(0, oldIn + delta);
        cl.start = tS;
        try { cl.inPoint = tI; } catch (ei) {}
      }
      if (typeof newEndSec === "number" && !isNaN(newEndSec) && newEndSec > Number(cl.start.seconds) + 0.04) {
        var tE = new Time(); tE.seconds = newEndSec;
        cl.end = tE;
      }
      return ok({
        trimmed: true,
        name: cl.name,
        startSec: Math.round(Number(cl.start.seconds) * 1000) / 1000,
        endSec: Math.round(Number(cl.end.seconds) * 1000) / 1000
      });
    } catch (e) {
      return fail("trimClip error: " + e.toString());
    }
  }

  function closeGaps(trackIndex) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      var ti = (typeof trackIndex === "number" && trackIndex >= 0) ? trackIndex : 0;
      if (ti >= seq.videoTracks.numTracks) return fail("Track V" + (ti + 1) + " not found.");
      var vt = seq.videoTracks[ti];
      if (vt.isLocked()) return fail("Track V" + (ti + 1) + " is locked.");
      var closed = 0;
      var cursor = 0;
      for (var c = 0; c < vt.clips.numItems; c++) {
        var cl = vt.clips[c];
        var st = Number(cl.start.seconds);
        var dur = Number(cl.end.seconds) - st;
        if (st > cursor + 0.03) {
          var delta = cursor - st;
          var dt = new Time();
          dt.seconds = delta;
          cl.move(dt);
          closed++;
          cursor = cursor + dur;
        } else {
          cursor = Math.max(cursor, Number(cl.end.seconds));
        }
      }
      return ok({ track: "V" + (ti + 1), gapsClosed: closed, totalDurationSec: Math.round(cursor * 1000) / 1000 });
    } catch (e) {
      return fail("closeGaps error: " + e.toString());
    }
  }

  function setClipVolume(trackIndex, clipIndex, gainDb) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      var db = Number(gainDb);
      if (isNaN(db)) return fail("Invalid gainDb.");
      // Premiere Volume Level property uses linear amplitude (0.0 .. 1.0+ where 1.0 = 0 dB? Actually QE/DOM Volume Level uses 0..1 normalized or dB depending on component; 10^(dB/20) * 0.177828 is standard Premiere linear mapping, 0dB ≈ 0.177828)
      var linearVal = Math.min(1.0, Math.max(0.0, 0.17782794 * Math.pow(10, db / 20)));
      var updated = 0;
      for (var a = 0; a < seq.audioTracks.numTracks; a++) {
        if (typeof trackIndex === "number" && trackIndex >= 0 && a !== trackIndex) continue;
        var at = seq.audioTracks[a];
        for (var c = 0; c < at.clips.numItems; c++) {
          if (typeof clipIndex === "number" && clipIndex >= 0 && c !== clipIndex) continue;
          if ((typeof trackIndex !== "number" || trackIndex < 0) && !at.clips[c].isSelected()) continue;
          var cl = at.clips[c];
          for (var m = 0; m < cl.components.numItems; m++) {
            var comp = cl.components[m];
            if (comp.displayName === "Volume") {
              for (var p = 0; p < comp.properties.numItems; p++) {
                if (comp.properties[p].displayName === "Level") {
                  try { comp.properties[p].setTimeVarying(false); } catch (et) {}
                  comp.properties[p].setValue(linearVal, true);
                  updated++;
                }
              }
            }
          }
        }
      }
      if (updated === 0) return fail("لم يتم العثور على كليب صوتي لتعديل مستواه.");
      return ok({ updated: updated, gainDb: db });
    } catch (e) {
      return fail("setClipVolume error: " + e.toString());
    }
  }

  function setClipEnabled(kind, trackIndex, clipIndex, disabled) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      var isA = (String(kind || "video").toLowerCase() === "audio");
      var tracks = isA ? seq.audioTracks : seq.videoTracks;
      var ti = Number(trackIndex), ci = Number(clipIndex);
      if (ti < 0 || ti >= tracks.numTracks || ci < 0 || ci >= tracks[ti].clips.numItems) return fail("Clip not found.");
      tracks[ti].clips[ci].disabled = !!disabled;
      return ok({ name: tracks[ti].clips[ci].name, disabled: !!tracks[ti].clips[ci].disabled });
    } catch (e) {
      return fail("setClipEnabled error: " + e.toString());
    }
  }

  function getMediaAtTime(timeSec, kind) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("No active sequence.");
      var t = (typeof timeSec === "number" && !isNaN(timeSec) && timeSec >= 0) ? timeSec : Number(seq.getPlayerPosition().seconds);
      var isA = (String(kind || "video").toLowerCase() === "audio");
      var tracks = isA ? seq.audioTracks : seq.videoTracks;
      // Search top-down for video (highest visible layer), bottom-up for audio (A1 voiceover first)
      if (!isA) {
        for (var v = tracks.numTracks - 1; v >= 0; v--) {
          var vt = tracks[v];
          if (vt.isMuted()) continue;
          for (var c = 0; c < vt.clips.numItems; c++) {
            var cl = vt.clips[c];
            if (cl.disabled) continue;
            var st = Number(cl.start.seconds), en = Number(cl.end.seconds);
            if (t >= st - 0.02 && t <= en + 0.02 && cl.projectItem) {
              var mp = "";
              try { mp = cl.projectItem.getMediaPath() || ""; } catch (em) {}
              if (mp) {
                var srcSec = Math.max(0, Number(cl.inPoint.seconds) + (t - st));
                return ok({
                  kind: "video", trackIndex: v, clipIndex: c, name: cl.name,
                  mediaPath: mp, timelineSec: t, sourceSec: Math.round(srcSec * 1000) / 1000,
                  startSec: st, endSec: en, inPointSec: Number(cl.inPoint.seconds), isStill: isStillClip(cl)
                });
              }
            }
          }
        }
      } else {
        for (var a = 0; a < tracks.numTracks; a++) {
          var at = tracks[a];
          if (at.isMuted()) continue;
          for (var ac = 0; ac < at.clips.numItems; ac++) {
            var acl = at.clips[ac];
            if (acl.disabled) continue;
            var ast = Number(acl.start.seconds), aen = Number(acl.end.seconds);
            if (t >= ast - 0.02 && t <= aen + 0.02 && acl.projectItem) {
              var amp = "";
              try { amp = acl.projectItem.getMediaPath() || ""; } catch (eam) {}
              if (amp) {
                var asrcSec = Math.max(0, Number(acl.inPoint.seconds) + (t - ast));
                return ok({
                  kind: "audio", trackIndex: a, clipIndex: ac, name: acl.name,
                  mediaPath: amp, timelineSec: t, sourceSec: Math.round(asrcSec * 1000) / 1000,
                  startSec: ast, endSec: aen, inPointSec: Number(acl.inPoint.seconds)
                });
              }
            }
          }
        }
      }
      return fail("No active " + (isA ? "audio" : "video") + " clip found at " + t.toFixed(2) + "s.");
    } catch (e) {
      return fail("getMediaAtTime error: " + e.toString());
    }
  }


  function scaleSelectedClip(scalePct, deltaPct) {
    try {
      var seq = app.project.activeSequence;
      if (!seq) return fail("لا يوجد سيكونس مفتوح في بريمير.");
      var targets = [];
      for (var v = seq.videoTracks.numTracks - 1; v >= 0; v--) {
        var vt = seq.videoTracks[v];
        if(vt.isLocked && vt.isLocked())continue;
        for (var c = 0; c < vt.clips.numItems; c++) {
          if (vt.clips[c].isSelected()) targets.push(vt.clips[c]);
        }
      }
      if (!targets.length) {
        var ph = Number(seq.getPlayerPosition().seconds);
        for (var v2 = seq.videoTracks.numTracks - 1; v2 >= 0; v2--) {
          var vt2 = seq.videoTracks[v2];
          if(vt2.isLocked && vt2.isLocked())continue;
          for (var c2 = 0; c2 < vt2.clips.numItems; c2++) {
            var cl = vt2.clips[c2];
            if (Number(cl.start.seconds) <= ph + 0.02 && Number(cl.end.seconds) >= ph - 0.02) {
              targets.push(cl); break;
            }
          }
          if (targets.length) break;
        }
      }
      if (!targets.length) return fail("حدد كليب العنوان على التايملاين أو ضع المؤشر فوقه أولاً.");
      var lastVal = 100, changed = 0;
      for (var i = 0; i < targets.length; i++) {
        var props = findMotionProps(targets[i], true);
        if (!props || !props.scale) continue;
        var cur = 100;
        try { cur = Number(props.scale.getValue()) || 100; } catch (_) {}
        var nextVal = (typeof deltaPct === "number" && deltaPct !== 0)
          ? Math.max(20, Math.min(300, Math.round(cur + deltaPct)))
          : Math.max(20, Math.min(300, Number(scalePct) || 100));
        try {
          if (props.scale.isTimeVarying && props.scale.isTimeVarying()) continue;
          props.scale.setValue(nextVal, true);
          // Keep lower-third / caption clips locked in bottom-right corner instead of drifting UP/LEFT toward center when shrunk
          if (props.pos && cur !== nextVal && !(props.pos.isTimeVarying && props.pos.isTimeVarying())) {
            try {
              var posVal = props.pos.getValue();
              if (posVal && posVal.length >= 2) {
                var clipObj = targets[i];
                var cName = String(clipObj.name || "").toLowerCase();
                var isCenterTitle = (cName.indexOf("title") !== -1 && cName.indexOf("lower") === -1 && clipObj.parentTrackIndex === 4);
                var isLower = (clipObj.parentTrackIndex === 3) || (!isCenterTitle && (cName.indexOf("lower") !== -1 || cName.indexOf("hl_") !== -1 || cName.indexOf("caption") !== -1 || cName.indexOf("medialab") !== -1));
                if (isLower) {
                  var deltaRatio = (cur - nextVal) / 100.0;
                  var dxNorm = 0.30 * deltaRatio;
                  var dyNorm = 0.32 * deltaRatio;
                  var newX = Math.max(0.05, Math.min(0.96, Number(posVal[0]) + dxNorm));
                  var newY = Math.max(0.05, Math.min(0.96, Number(posVal[1]) + dyNorm));
                  props.pos.setValue([newX, newY], true);
                }
              }
            } catch (_pErr) {}
          }
          lastVal = nextVal; changed++;
        } catch (_) {}
      }
      if (!changed) return fail("No unlocked clip with editable (non-keyframed) scale.");
      return ok({ count: changed, skipped: targets.length - changed, scale: lastVal });
    } catch (e) {
      return fail("scaleSelectedClip error: " + e.toString());
    }
  }

  function getSelectedMediaItems(includeAudio) {
    try {
      var seq = app.project.activeSequence;
      var fps = 30;
      var playheadSec = 0;
      var seqW = 1920, seqH = 1080;
      var items = [];
      var readMotion = function(clip) {
        var m = { scale: 100, posX: 0.5, posY: 0.5 };
        try {
          if (!clip || !clip.components) return m;
          for (var ci = 0; ci < clip.components.numItems; ci++) {
            var comp = clip.components[ci];
            if (!comp) continue;
            var cn = String(comp.displayName || comp.matchName || "").toLowerCase();
            if (cn.indexOf("motion") !== -1 || cn.indexOf("adbe motion") !== -1) {
              for (var pi = 0; pi < comp.properties.numItems; pi++) {
                var pr = comp.properties[pi];
                if (!pr) continue;
                var pn = String(pr.displayName || "").toLowerCase();
                if (pn === "scale" || pn === "scale height") {
                  var sv = Number(pr.getValue());
                  if (sv > 0) m.scale = sv;
                } else if (pn === "position") {
                  var pv = pr.getValue();
                  if (pv && pv.length >= 2) {
                    m.posX = Number(pv[0]);
                    m.posY = Number(pv[1]);
                  }
                }
              }
              break;
            }
          }
        } catch (_) {}
        return m;
      };
      if (seq) {
        try {
          var tpf = Number(seq.timebase);
          if (tpf > 0) fps = Math.round((254016000000 / tpf) * 100) / 100;
        } catch (_) {}
        try {
          seqW = Number(seq.frameSizeHorizontal) || 1920;
          seqH = Number(seq.frameSizeVertical) || 1080;
        } catch (_) {}
        try { playheadSec = Number(seq.getPlayerPosition().seconds) || 0; } catch (_) {}
        for (var v = seq.videoTracks.numTracks - 1; v >= 0; v--) {
          var vt = seq.videoTracks[v];
          for (var c = 0; c < vt.clips.numItems; c++) {
            var cl = vt.clips[c];
            if (!cl.isSelected()) continue;
            var mp = "";
            try { if (cl.projectItem && cl.projectItem.getMediaPath) mp = String(cl.projectItem.getMediaPath() || ""); } catch (_) {}
            if (!mp) continue;
            var mot = readMotion(cl);
            items.push({
              source: "timeline_selected",
              kind: "video",
              sequenceId: String(seq.sequenceID || seq.name),
              name: String(cl.name || ""),
              mediaPath: mp,
              trackIndex: v,
              motionScale: mot.scale,
              motionPosX: mot.posX,
              motionPosY: mot.posY,
              seqW: seqW,
              seqH: seqH,
              startSec: Number(cl.start.seconds) || 0,
              endSec: Number(cl.end.seconds) || 0,
              durationSec: Math.max(0.1, (Number(cl.end.seconds) || 0) - (Number(cl.start.seconds) || 0)),
              inPointSec: Number(cl.inPoint.seconds) || 0,
              outPointSec: Number(cl.outPoint.seconds) || 0,
              playheadSec: playheadSec,
              fps: fps
            });
          }
        }
        // Audio separation can explicitly request selected audio without changing photo/video tools.
        if (includeAudio) {
          for (var ai = seq.audioTracks.numTracks - 1; ai >= 0; ai--) {
            var at = seq.audioTracks[ai];
            for (var ac = 0; ac < at.clips.numItems; ac++) {
              var acl = at.clips[ac];
              if (!acl.isSelected()) continue;
              var ap = "";
              try { ap = String(acl.projectItem.getMediaPath() || ""); } catch (_) {}
              if (!ap) continue;
              items.push({source:"timeline_selected", kind:"audio", sequenceId:String(seq.sequenceID || seq.name),
                name:String(acl.name || ""),mediaPath:ap,trackIndex:ai,startSec:Number(acl.start.seconds),
                endSec:Number(acl.end.seconds),durationSec:Number(acl.end.seconds)-Number(acl.start.seconds),
                inPointSec:Number(acl.inPoint.seconds),outPointSec:Number(acl.outPoint.seconds),fps:fps});
            }
          }
        }
        // Fallback: clip directly under playhead on topmost video track
        if (!items.length) {
          for (var v2 = seq.videoTracks.numTracks - 1; v2 >= 0; v2--) {
            var vt2 = seq.videoTracks[v2];
            for (var c2 = 0; c2 < vt2.clips.numItems; c2++) {
              var cl2 = vt2.clips[c2];
              var s2 = Number(cl2.start.seconds) || 0, e2 = Number(cl2.end.seconds) || 0;
              if (s2 <= playheadSec + 0.04 && e2 >= playheadSec - 0.04) {
                var mp2 = "";
                try { if (cl2.projectItem && cl2.projectItem.getMediaPath) mp2 = String(cl2.projectItem.getMediaPath() || ""); } catch (_) {}
                if (mp2) {
                  items.push({
                    source: "timeline_playhead",
                    kind: "video",
                    sequenceId: String(seq.sequenceID || seq.name),
                    name: String(cl2.name || ""),
                    mediaPath: mp2,
                    trackIndex: v2,
                    startSec: s2,
                    endSec: e2,
                    durationSec: Math.max(0.1, e2 - s2),
                    inPointSec: Number(cl2.inPoint.seconds) || 0,
                    outPointSec: Number(cl2.outPoint.seconds) || 0,
                    playheadSec: playheadSec,
                    fps: fps
                  });
                  break;
                }
              }
            }
            if (items.length) break;
          }
        }
      }
      // Also check selected items in Project Bin if still empty
      if (!items.length && app.getCurrentProjectViewSelection) {
        try {
          var sel = app.getCurrentProjectViewSelection();
          if (sel && sel.length) {
            for (var bi = 0; bi < sel.length; bi++) {
              var pi = sel[bi];
              var bmp = "";
              try { if (pi && pi.getMediaPath) bmp = String(pi.getMediaPath() || ""); } catch (_) {}
              if (bmp) {
                items.push({
                  source: "project_bin",
                  name: String(pi.name || ""),
                  mediaPath: bmp,
                  trackIndex: 1,
                  startSec: playheadSec,
                  endSec: playheadSec + 5,
                  durationSec: 5,
                  inPointSec: 0,
                  outPointSec: 5,
                  playheadSec: playheadSec,
                  fps: fps
                });
              }
            }
          }
        } catch (_) {}
      }
      return ok({ items: items, fps: fps, playheadSec: playheadSec });
    } catch (e) {
      return fail("getSelectedMediaItems error: " + e.toString());
    }
  }

  return {
    getProjectInfo: getProjectInfo,
    getSelectedMediaItems: getSelectedMediaItems,
    getFirstMediaPathForSilence: getFirstMediaPathForSilence,
    importAndInsertMedia: importAndInsertMedia,
    checkOverlayPlan: checkOverlayPlan,
    placeOverlays: placeOverlays,
    replaceClipInPlace: replaceClipInPlace,
    insertMediaAtTime: insertMediaAtTime,
    insertMogrt: insertMogrt,
    addSmartZoom: addSmartZoom,
    cutSilences: cutSilences,
    duplicateSequence: duplicateSequence,
    addMarker: addMarker,
    importSrtCaptions: importSrtCaptions,
    applyBasicColor: applyBasicColor,
    addTransitionsBetweenCuts: addTransitionsBetweenCuts,
    removeAllTransitions: removeAllTransitions,
    importMediaToBin: importMediaToBin,
    checkTransitions: checkTransitions,
    autoZoomImages: autoZoomImages,
    removeAllAutoZoom: removeAllAutoZoom,
    getCutTimes: getCutTimes,
    placeOverlay: placeOverlay,
    placeOverlaysAtCuts: placeOverlaysAtCuts,
    replaceSelectedWithFile: replaceSelectedWithFile,
    applyEffectToSelected: applyEffectToSelected,
    addAdjustmentLayerZoom: addAdjustmentLayerZoom,
    removeSmartZoomAtPlayhead: removeSmartZoomAtPlayhead,
    getTimelineClips: getTimelineClips,
    setPlayhead: setPlayhead,
    setTrackState: setTrackState,
    moveClip: moveClip,
    flattenVideoTracks: flattenVideoTracks,
    deleteClips: deleteClips,
    razorCut: razorCut,
    trimClip: trimClip,
    closeGaps: closeGaps,
    setClipVolume: setClipVolume,
    setClipEnabled: setClipEnabled,
    getMediaAtTime: getMediaAtTime,
    scaleSelectedClip: scaleSelectedClip,
    getCutEdgeSpecs: getCutEdgeSpecs,
    replaceEdgeWithMirrorClip: replaceEdgeWithMirrorClip,
    addAudioTransitionsBetweenCuts: addAudioTransitionsBetweenCuts
  };
})();
