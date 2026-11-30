const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const AgroEngine = require('../js/agronomy-engine.js');
const AgroDroneMission = require('../js/drone-mission.js');
const AgroEdgeVision = require('../js/edge-vision.js');
const AgroTraceability = require('../js/traceability.js');
const AgroOfflineMap = require('../js/offline-map.js');

test('AgroEngine computes geodesic area for ~1 hectare square polygon', () => {
    // ~100m x 100m square near equator (~0.0009 deg)
    const square = [
        { lat: 9.0000, lng: -79.5000 },
        { lat: 9.0009, lng: -79.5000 },
        { lat: 9.0009, lng: -79.4991 },
        { lat: 9.0000, lng: -79.4991 }
    ];
    const metrics = AgroEngine.computePolygonMetrics(square);
    assert.ok(metrics.areaHa > 0.85 && metrics.areaHa < 1.15, `Expected ~1.0 ha, got ${metrics.areaHa}`);
    assert.equal(metrics.isEstimated, false);
    assert.ok(metrics.perimeterM > 360 && metrics.perimeterM < 440);
});

test('AgroEngine Hargreaves ET0 & deterministic crop report produce consistent output without randomness', () => {
    const crop = {
        id: 60,
        name: 'Maíz Dorado Experimental',
        sowing_date: new Date(Date.now() - 40 * 86400000).toISOString().slice(0, 10),
        latitude: 9.0,
        longitude: -79.5
    };
    const weatherDaily = {
        time: ['2026-11-25', '2026-11-26', '2026-11-27'],
        temperature_2m_max: [31, 32, 30],
        temperature_2m_min: [21, 22, 20],
        precipitation_sum: [0, 4.5, 0]
    };

    const r1 = AgroEngine.computeCropAgronomyReport({ crop, weatherDaily });
    const r2 = AgroEngine.computeCropAgronomyReport({ crop, weatherDaily });

    assert.deepEqual(r1, r2, 'Agronomy report must be 100% deterministic');
    assert.ok(r1.et0Today > 2 && r1.et0Today < 10);
    assert.ok(r1.dailyLitersToday >= 0);
    assert.equal(r1.dailySeries.length, 3);
    assert.ok(['Germinación / Emergencia', 'Desarrollo Vegetativo', 'Floración / Cuajado', 'Llenado / Maduración'].includes(r1.stage));
});

test('AgroDroneMission generates lawnmower waypoints and exports valid MAVLink & KML', () => {
    const poly = AgroDroneMission.buildParcelPolygon({ latitude: 9.0, longitude: -79.5 });
    const mission = AgroDroneMission.generateLawnMowerWaypoints(poly, {
        altitude: 20,
        speed: 6,
        overlap: 75,
        baseSwath: 12
    });

    assert.ok(mission.waypoints.length >= 4, 'Must generate >= 4 survey waypoints');
    assert.ok(mission.totalDistanceM > 0);
    assert.ok(mission.estTimeMin >= 1);

    const wpl = AgroDroneMission.exportMAVLinkWaypoints(mission.waypoints, { altitude: 20, speed: 6 });
    assert.ok(wpl.startsWith('QGC WPL 110\n'));
    assert.ok(wpl.includes('\t20\t')); // MAV_CMD_NAV_RETURN_TO_LAUNCH

    const kml = AgroDroneMission.exportKML(mission.polygon, mission.waypoints, 'Mision Test');
    assert.ok(kml.includes('<kml xmlns="http://www.opengis.net/kml/2.2">'));
    assert.ok(kml.includes('<LineString>'));
});

test('AgroEdgeVision spectral classifier detects healthy foliage vs rust, necrosis, mildew, and mixed stress', () => {
    const healthyStats = AgroEdgeVision.classifySpectralStats({
        healthyPct: 86,
        chlorosisPct: 10,
        necrosisPct: 4,
        mildewPct: 0,
        avgExg: 42,
        avgNgrdi: 0.25
    });
    assert.equal(healthyStats.severity, 'healthy');
    assert.ok(healthyStats.confidence >= 68);

    const rustStats = AgroEdgeVision.classifySpectralStats({
        healthyPct: 35,
        chlorosisPct: 25,
        necrosisPct: 40,
        rustRatio: 0.65,
        avgExg: 5,
        avgNgrdi: -0.15
    });
    assert.equal(rustStats.severity, 'critical');
    assert.ok(rustStats.diagnosis.includes('Roya'));

    const lowHealthyMixedStats = AgroEdgeVision.classifySpectralStats({
        healthyPct: 42,
        chlorosisPct: 12,
        necrosisPct: 8,
        mildewPct: 6,
        avgExg: 14,
        avgNgrdi: 0.04
    });
    assert.notEqual(lowHealthyMixedStats.severity, 'healthy', 'Degraded foliage below 65% healthy must never classify as healthy');

    const mildewStats = AgroEdgeVision.classifySpectralStats({
        healthyPct: 55,
        chlorosisPct: 10,
        necrosisPct: 3,
        mildewPct: 32,
        avgExg: 12,
        avgNgrdi: 0.05
    });
    assert.equal(mildewStats.severity, 'critical');
    assert.ok(mildewStats.diagnosis.includes('Oídio'));

    const holedLeafStats = AgroEdgeVision.classifySpectralStats({
        healthyPct: 72,
        chlorosisPct: 5,
        necrosisPct: 3,
        mildewPct: 0,
        holePct: 16,
        fragmentationPct: 10.5,
        avgExg: 28,
        avgNgrdi: 0.14
    });
    assert.notEqual(holedLeafStats.severity, 'healthy', 'Perforated leaf with holes must never classify as healthy');
    assert.ok(holedLeafStats.diagnosis.includes('Perforaciones') || holedLeafStats.diagnosis.includes('Masticadoras'));
    assert.ok(holedLeafStats.healthStatus.includes('DAÑO') || holedLeafStats.healthStatus.includes('PLAGA'));
});

test('AgroTraceability computes ROI, SHA-256 passport hash, and deterministic SVG QR', async () => {
    const roi = AgroTraceability.computeParcelROI({
        cropName: 'Café Arábica',
        areaHa: 2.5,
        yieldIndex: 1.05,
        fertilizerLogsCount: 3,
        netIrrigationMm: 4.2
    });
    assert.ok(roi.grossRevenueUsd > roi.totalCostUsd);
    assert.ok(roi.waterSavedLiters > 0);

    const payload = { id: 60, name: 'Café', sowing_date: '2026-08-01', latitude: 9.0, longitude: -79.5, logsCount: 3, activitiesCount: 10 };
    const hash1 = await AgroTraceability.computePassportHash(payload);
    const hash2 = await AgroTraceability.computePassportHash(payload);

    assert.equal(hash1, hash2);
    assert.equal(hash1.length, 64);

    const svg = AgroTraceability.generatePassportMatrixSVG(hash1, 120);
    assert.ok(svg.startsWith('<svg ') && svg.includes('viewBox="0 0 120 120"'));
});

test('Security check: config.js has no hardcoded OpenRouter API keys', () => {
    const cfg = fs.readFileSync(path.join(__dirname, '..', 'js', 'config.js'), 'utf8');
    assert.equal(/sk-or-v1-[A-Za-z0-9]+/.test(cfg), false);
});

test('AgroOfflineMap built-in regional gazetteer finds places offline', () => {
    const hits = AgroOfflineMap.searchPlaces('San Miguel');
    assert.ok(hits.length >= 1 && hits[0].name.includes('San Miguel'));
});

test('AgroEdgeVision BFS hole detector ignores open inter-leaf gaps and detects true enclosed holes', () => {
    const W = 60, H = 60;
    const total = W * H;
    const brightArr = new Uint8Array(total).fill(240);

    // Case 1: Two separate healthy leaves with an open background gap between them
    const multiLeaf = new Uint8Array(total);
    for (let y = 10; y < 50; y++) {
        for (let x = 6; x < 24; x++) multiLeaf[y * W + x] = 1;
        for (let x = 34; x < 54; x++) multiLeaf[y * W + x] = 1;
    }
    const noHoleRes = AgroEdgeVision.detectEnclosedHolePixels(multiLeaf, W, H, 1520, brightArr);
    assert.equal(noHoleRes.holeComponents, 0);
    assert.equal(noHoleRes.holeCount, 0);

    // Case 2: One contiguous leaf with 3 true enclosed chewed holes inside
    const holedLeaf = new Uint8Array(total);
    for (let y = 6; y < 54; y++) {
        for (let x = 6; x < 54; x++) holedLeaf[y * W + x] = 1;
    }
    const punchHole = (cx, cy, r) => {
        for (let y = cy - r; y <= cy + r; y++) {
            for (let x = cx - r; x <= cx + r; x++) {
                if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) {
                    holedLeaf[y * W + x] = 0;
                }
            }
        }
    };
    punchHole(18, 18, 3);
    punchHole(38, 22, 3);
    punchHole(28, 40, 3);

    const holeRes = AgroEdgeVision.detectEnclosedHolePixels(holedLeaf, W, H, 2200, brightArr);
    assert.equal(holeRes.holeComponents, 3);
    assert.ok(holeRes.holeCount >= 60);
});

test('AgroEdgeVision produces rich nuanced diagnoses from Excelente to Crítico', () => {
    const excellent = AgroEdgeVision.classifySpectralStats({ healthyPct: 91, chlorosisPct: 2, necrosisPct: 1, mildewPct: 1, holePct: 0, holeComponents: 0, avgExg: 56 });
    assert.ok(excellent.diagnosis.includes('Excelente'));
    assert.equal(excellent.severity, 'healthy');
    assert.ok(excellent.healthScorePct >= 88);

    const mildChlorosis = AgroEdgeVision.classifySpectralStats({ healthyPct: 68, chlorosisPct: 16, necrosisPct: 3, mildewPct: 2, holePct: 0, holeComponents: 0, avgExg: 24 });
    assert.ok(mildChlorosis.diagnosis.includes('Clorosis Inicial'));
    assert.equal(mildChlorosis.severity, 'warning');

    const mildWaterStress = AgroEdgeVision.classifySpectralStats({ healthyPct: 70, chlorosisPct: 9, necrosisPct: 2, mildewPct: 2, holePct: 0, holeComponents: 0, avgExg: 18 });
    assert.ok(mildWaterStress.diagnosis.includes('Estrés Hídrico'));

    const blight = AgroEdgeVision.classifySpectralStats({ healthyPct: 52, chlorosisPct: 12, necrosisPct: 18, rustRatio: 0.1, holePct: 0, holeComponents: 0, avgExg: 20 });
    assert.ok(blight.diagnosis.includes('Necrosis Foliar Activa'));
    assert.equal(blight.severity, 'warning');

    const critical = AgroEdgeVision.classifySpectralStats({ healthyPct: 20, chlorosisPct: 28, necrosisPct: 34, rustRatio: 0.15, holePct: 3, holeComponents: 1, avgExg: 5 });
    assert.ok(critical.diagnosis.includes('Estado Crítico'));
    assert.equal(critical.severity, 'critical');
});
