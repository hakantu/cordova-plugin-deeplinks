var assert = require('assert');
var fs = require('fs');
var os = require('os');
var path = require('path');
var xmlHelper = require('../hooks/lib/xmlHelper');
var writer = require('../hooks/lib/android/manifestWriter');

var VIEW = 'android.intent.action.VIEW';
var NFC = 'android.nfc.action.NDEF_DISCOVERED';
var DEFAULT = 'android.intent.category.DEFAULT';
var BROWSABLE = 'android.intent.category.BROWSABLE';

function named(name) { return { '$': { 'android:name': name } }; }
function link(action, categories) {
  return {
    '$': { 'android:autoVerify': 'true', 'android:exported': 'true' },
    action: [named(action)],
    category: categories.map(named),
    data: [{ '$': { 'android:scheme': 'https', 'android:host': 'old.example.test' } }]
  };
}

var cases = 0;
['AndroidManifest.xml', 'app/src/main/AndroidManifest.xml'].forEach(function(location) {
  ['MainActivity', 'org.example.CustomLauncher'].forEach(function(activityName) {
    var root = fs.mkdtempSync(path.join(os.tmpdir(), 'deeplinks-test-'));
    try {
      var manifestPath = path.join(root, 'platforms/android', location);
      fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
      var launcher = {
        action: [named('android.intent.action.MAIN')],
        category: [named('android.intent.category.LAUNCHER')]
      };
      var unrelated = { action: [named('org.example.UNRELATED')] };
      var otherActivity = {
        '$': { 'android:name': 'org.example.OtherActivity' },
        'intent-filter': [link(VIEW, [DEFAULT, BROWSABLE])]
      };
      var manifest = { manifest: {
        '$': { 'xmlns:android': 'http://schemas.android.com/apk/res/android' },
        application: [{ activity: [{
          '$': { 'android:name': activityName, 'android:exported': 'true' },
          'intent-filter': [launcher, unrelated, link(VIEW, [DEFAULT, BROWSABLE]),
            link(NFC, [DEFAULT]), link(NFC, [DEFAULT]), link(NFC, [DEFAULT, BROWSABLE])]
        }, otherActivity] }]
      } };
      assert.strictEqual(xmlHelper.writeJsonAsXml(manifest, manifestPath), true);
      var context = { opts: { projectRoot: root } };
      var preferences = { hosts: [
        { name: 'one.example.test', scheme: 'https', paths: ['*', '/exact', 'items/*'] },
        { name: 'two.example.test', scheme: 'https', paths: ['/other'] }
      ] };
      writer.writePreferences(context, preferences);
      var first = fs.readFileSync(manifestPath, 'utf8');
      var activities = xmlHelper.readXmlAsJson(manifestPath).manifest.application[0].activity;
      var filters = activities[0]['intent-filter'];
      assert.strictEqual(activities[0]['$']['android:exported'], 'true');
      assert.deepStrictEqual(activities[1], otherActivity);
      assert.deepStrictEqual(filters.slice(0, 2), [launcher, unrelated]);
      assert.strictEqual(filters.length, 10);
      var expectedData = [
        { 'android:host': 'one.example.test', 'android:scheme': 'https' },
        { 'android:host': 'one.example.test', 'android:scheme': 'https', 'android:path': '/exact' },
        { 'android:host': 'one.example.test', 'android:scheme': 'https', 'android:pathPattern': '/items/.*' },
        { 'android:host': 'two.example.test', 'android:scheme': 'https', 'android:path': '/other' }
      ];
      expectedData.forEach(function(data, index) {
        var view = filters[2 + index * 2];
        var nfc = filters[3 + index * 2];
        assert.deepStrictEqual(view.action, [named(VIEW)]);
        assert.strictEqual(view['$']['android:autoVerify'], 'true');
        assert.deepStrictEqual(view.category, [named(DEFAULT), named(BROWSABLE)]);
        assert.deepStrictEqual(nfc.action, [named(NFC)]);
        assert.deepStrictEqual(nfc.category, [named(DEFAULT)]);
        assert.strictEqual((nfc['$'] || {})['android:autoVerify'], undefined);
        assert.strictEqual((nfc['$'] || {})['android:exported'], undefined);
        assert.deepStrictEqual(view.data, [{ '$': data }]);
        assert.deepStrictEqual(nfc.data, view.data);
      });
      for (var repeat = 0; repeat < 3; repeat++) {
        writer.writePreferences(context, preferences);
        assert.strictEqual(fs.readFileSync(manifestPath, 'utf8'), first);
      }
      writer.writePreferences(context, { hosts: [preferences.hosts[1]] });
      filters = xmlHelper.readXmlAsJson(manifestPath).manifest.application[0].activity[0]['intent-filter'];
      assert.strictEqual(filters.length, 4);
      assert.strictEqual(filters[2].data[0]['$']['android:host'], 'two.example.test');
      assert.strictEqual(filters[3].data[0]['$']['android:host'], 'two.example.test');
      cases++;
    } finally {
      assert.strictEqual(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
      assert.ok(path.basename(root).indexOf('deeplinks-test-') === 0);
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
console.log('Passed ' + cases + ' Android manifest regression scenarios.');
