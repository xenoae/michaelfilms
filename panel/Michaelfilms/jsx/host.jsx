// The part that works inside After Effects. Every function answers "ok|message" or "no|message"
var mfPanel = (function () {
  function comp() { var c = app.project ? app.project.activeItem : null; if (!(c instanceof CompItem)) throw new Error('Open a composition first.'); return c; }
  function done(name, work) {
    app.beginUndoGroup(name);
    try { var m = work(); app.endUndoGroup(); return 'ok|' + m; }
    catch (e) { app.endUndoGroup(); return 'no|' + (e.message || e.toString()); }
  }
  function bin() { var i, x; for (i = 1; i <= app.project.numItems; i++) { x = app.project.item(i); if (x instanceof FolderItem && x.name === 'Michaelfilms' && x.parentFolder === app.project.rootFolder) return x; } return app.project.items.addFolder('Michaelfilms'); }
  function file(path) { var f = new File(path); if (!f.exists) throw new Error('The file is missing. Try again.'); return f; }
  // the same file is only brought into the project once
  function footage(path) {
    var f = file(path), i, x; for (i = 1; i <= app.project.numItems; i++) { x = app.project.item(i); if (x instanceof FootageItem && x.file && x.file.fsName === f.fsName) return x; }
    var o = new ImportOptions(f); if (o.canImportAs(ImportAsType.FOOTAGE)) o.importAs = ImportAsType.FOOTAGE; x = app.project.importFile(o); x.parentFolder = bin(); return x;
  }
  function visual(l) { return (l instanceof AVLayer || l instanceof TextLayer || l instanceof ShapeLayer) && l.hasVideo; }
  return {
    // on every selected layer, or on a new adjustment layer when nothing is selected
    look: function (path, name) {
      return done('Add ' + name, function () {
        var c = comp(), f = file(path), picked = [], was = [], i, l, n = 0, bad = '';
        for (i = 0; i < c.selectedLayers.length; i++) { was.push(c.selectedLayers[i]); if (visual(c.selectedLayers[i])) picked.push(c.selectedLayers[i]); }
        var fresh = !picked.length;
        if (fresh) { l = c.layers.addSolid([1, 1, 1], name, c.width, c.height, c.pixelAspect, c.duration); l.adjustmentLayer = true; l.startTime = 0; picked.push(l); if (was.length && !visual(was[0])) l.moveToBeginning(); }
        // After Effects can put a preset on everything that is selected, so each layer gets it alone
        for (i = 1; i <= c.numLayers; i++) c.layer(i).selected = false;
        for (i = 0; i < picked.length; i++) { picked[i].selected = true; try { picked[i].applyPreset(f); n++; } catch (e) { bad = e.message || e.toString(); } picked[i].selected = false; }
        if (fresh && !n) { picked[0].remove(); picked = []; }
        for (i = 0; i < (fresh ? picked : was).length; i++) (fresh ? picked : was)[i].selected = true;
        if (!n) throw new Error('After Effects could not add it. ' + bad);
        return fresh ? 'Added on an adjustment layer' : n === 1 ? 'Added to the layer' : 'Added to ' + n + ' layers';
      });
    },
    sound: function (path, name) { return done('Add ' + name, function () { var c = comp(), t = c.time, l = c.layers.add(footage(path)); l.startTime = t; return 'Added at the playhead'; }); },
    overlay: function (path, name) {
      return done('Add ' + name, function () {
        var c = comp(), t = c.time, x = footage(path), l = c.layers.add(x); l.startTime = t; if (x.mainSource.isStill) { l.inPoint = t; l.outPoint = c.duration; }
        // big enough to fill the frame. Without see-through parts it goes on Screen, so black disappears
        var s = Math.max(c.width * c.pixelAspect / (x.width * x.pixelAspect), c.height / x.height) * 100; l.property('ADBE Transform Group').property('ADBE Scale').setValue([s, s, 100]);
        if (!x.mainSource.hasAlpha) l.blendingMode = BlendingMode.SCREEN; return 'Added at the playhead';
      });
    },
    project: function (path, name) { return done('Import ' + name, function () { var x = app.project.importFile(new ImportOptions(file(path))); x.parentFolder = bin(); return 'In your project, in the Michaelfilms folder'; }); }
  };
})();
