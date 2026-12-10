/* Agent location records: normalization and truthfulness rules.
   UMD: CommonJS for Node tests, window.LocationRules in the browser.
   Never invents coordinates, timestamps or live tracking status. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LocationRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function text(value) {
    if (value === null || value === undefined) return '';
    return String(value).trim();
  }

  function field(row, keys) {
    if (!row || typeof row !== 'object') return '';
    for (var i = 0; i < keys.length; i += 1) {
      if (!Object.prototype.hasOwnProperty.call(row, keys[i])) continue;
      var value = row[keys[i]];
      if (value === null || value === undefined) continue;
      if (typeof value === 'string' && value.trim() === '') continue;
      return value;
    }
    return '';
  }

  function nullableNumber(value) {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    var parsed = Number(String(value).replace(/[,%\s]/g, ''));
    return Number.isFinite(parsed) ? parsed : null;
  }

  /* A location timestamp must be explicitly supplied. The template's generic
     "Last Updated" directory column is deliberately not an alias. */
  function parseTimestamp(value) {
    if (value === null || value === undefined || value === '') return null;
    var date = null;
    if (value instanceof Date) {
      if (!Number.isNaN(value.getTime())) date = value;
    } else if (typeof value === 'number' && value > 20000 && value < 80000) {
      date = new Date(Math.round((value - 25569) * 86400000));
    } else {
      var raw = text(value);
      if (!raw) return null;
      var parsed = new Date(raw);
      if (!Number.isNaN(parsed.getTime())) date = parsed;
    }
    return date ? date.toISOString() : null;
  }

  function normalizeSource(explicit, verification, lat, lng) {
    var value = text(explicit).toLowerCase();
    if (/^(gps|device|phone|mobile)$/.test(value)) return 'gps';
    if (/synthetic|demo|unverified/.test(value)) return 'synthetic';
    if (/registered[- ]?office|office|directory/.test(value)) return 'registered-office';
    if (/synthetic|not verified|unverified/.test(text(verification).toLowerCase())) return 'synthetic';
    if (Number.isFinite(lat) && Number.isFinite(lng)) return 'registered-office';
    return 'unknown';
  }

  function normalizeLocation(row) {
    var code = text(field(row, ['agentCode', 'code', 'Agent Code']));
    var lat = nullableNumber(field(row, ['latitude', 'Latitude']));
    var lng = nullableNumber(field(row, ['longitude', 'Longitude']));
    var timestamp = parseTimestamp(field(row, [
      'locationTimestamp', 'Location Timestamp', 'Last GPS Update', 'GPS Timestamp'
    ]));
    var accuracy = nullableNumber(field(row, [
      'locationAccuracyMeters', 'Location Accuracy (m)', 'Accuracy (m)', 'GPS Accuracy (m)'
    ]));
    var verification = text(field(row, [
      'verificationStatus', 'Verification Status', 'locationVerified', 'Location Verified?'
    ]));
    return {
      agentCode: code,
      lat: lat,
      lng: lng,
      timestamp: timestamp,
      accuracyMeters: accuracy,
      source: normalizeSource(field(row, ['locationSource', 'Location Source', 'Location Type']), verification, lat, lng),
      verificationStatus: verification
    };
  }

  function isSynthetic(location) {
    if (!location) return false;
    return location.source === 'synthetic'
      || /synthetic|not verified|unverified/i.test(text(location.verificationStatus));
  }

  function isGpsFix(location) {
    if (!location) return false;
    return location.source === 'gps'
      && Boolean(location.timestamp)
      && Number.isFinite(location.lat)
      && Number.isFinite(location.lng);
  }

  function ageLabel(location, nowDate) {
    if (!location || !location.timestamp) return null;
    var now = nowDate instanceof Date ? nowDate : new Date();
    var then = new Date(location.timestamp);
    if (Number.isNaN(now.getTime()) || Number.isNaN(then.getTime())) return null;
    var minutes = Math.max(0, Math.floor((now.getTime() - then.getTime()) / 60000));
    var human;
    if (minutes < 1) human = 'just now';
    else if (minutes < 60) human = minutes + (minutes === 1 ? ' minute ago' : ' minutes ago');
    else if (minutes < 1440) {
      var hours = Math.floor(minutes / 60);
      human = hours + (hours === 1 ? ' hour ago' : ' hours ago');
    } else {
      var days = Math.floor(minutes / 1440);
      human = days + (days === 1 ? ' day old' : ' days old');
    }
    return 'Last known location · ' + human;
  }

  return { normalizeLocation: normalizeLocation, isSynthetic: isSynthetic, isGpsFix: isGpsFix, ageLabel: ageLabel };
});
