// ==UserScript==
// @name         GeoFS Runway Sharpener Only (Offline CSP-Safe)
// @author       Sulayman Jahangir
// @namespace    https://github.com
// @version      3.0
// @description  Sharpens HD runway imagery and draws crisp vector runway outlines & centerlines offline
// @match        https://www.geo-fs.com/geofs.php*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    const drawnRunways = new Set();

    const badge = document.createElement('div');
    badge.style.cssText = 'position:fixed;top:8px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,0.8);color:#0f0;font:11px monospace;padding:4px 8px;border-radius:4px;z-index:999999;pointer-events:none;';
    badge.textContent = 'RwySharpener: Starting...';
    document.body.appendChild(badge);

    function initSharpener() {
        if (!window.geofs || !geofs.api || !geofs.api.viewer || !window.Cesium || !geofs.aircraft || !geofs.aircraft.instance) {
            setTimeout(initSharpener, 1000);
            return;
        }

        const viewer = geofs.api.viewer;
        // Force HD imagery tiles to load at maximum sharpness down the runway
        viewer.scene.globe.maximumScreenSpaceError = 1.2;

        badge.textContent = 'RwySharpener: Active (HD + Crisp Lines)';
        setTimeout(() => { badge.style.display = 'none'; }, 4000);

        setInterval(() => {
            const loc = geofs.aircraft.instance.llaLocation;
            if (!loc || loc.length < 2) return;

            const lat = loc[0];
            const lon = loc[1];
            const userPos = Cesium.Cartesian3.fromDegrees(lon, lat);

            // Search GeoFS's internal runway/navigation database (works 100% offline)
            const runwayList = geofs.runways || (geofs.nav && geofs.nav.runways) || {};

            Object.entries(runwayList).forEach(([id, rwy]) => {
                if (!rwy || !rwy.location || drawnRunways.has(id)) return;

                const rwyPos = Cesium.Cartesian3.fromDegrees(rwy.location[1], rwy.location[0]);
                if (Cesium.Cartesian3.distance(userPos, rwyPos) <= 25000) {
                    drawCrispRunwayOutline(viewer, rwy);
                    drawnRunways.add(id);
                }
            });
        }, 3000);
    }

    function drawCrispRunwayOutline(viewer, rwy) {
        const rLat = rwy.location[0];
        const rLon = rwy.location[1];
        const headingRad = Cesium.Math.toRadians(rwy.heading || 0);
        const halfL = (rwy.length || 2500) / 2;
        const halfW = (rwy.width || 45) / 2;

        const metersPerDegLat = 111320;
        const metersPerDegLon = 111320 * Math.cos(Cesium.Math.toRadians(rLat));
        const cosH = Math.cos(headingRad);
        const sinH = Math.sin(headingRad);

        function offset(forward, right) {
            const dNorth = forward * cosH - right * sinH;
            const dEast = forward * sinH + right * cosH;
            return [
                rLon + (dEast / metersPerDegLon),
                rLat + (dNorth / metersPerDegLat)
            ];
        }

        const p1 = offset(halfL, -halfW);
        const p2 = offset(halfL, halfW);
        const p3 = offset(-halfL, halfW);
        const p4 = offset(-halfL, -halfW);

        // Crisp White Runway Edge Box (transparent center so real tire marks & numbers show through)
        viewer.entities.add({
            polyline: {
                positions: Cesium.Cartesian3.fromDegreesArray([...p1, ...p2, ...p3, ...p4, ...p1]),
                width: 2,
                material: Cesium.Color.WHITE.withAlpha(0.8),
                clampToGround: true
            }
        });

        // Crisp White Dashed Centerline
        const cStart = offset(halfL * 0.94, 0);
        const cEnd = offset(-halfL * 0.94, 0);
        viewer.entities.add({
            polyline: {
                positions: Cesium.Cartesian3.fromDegreesArray([...cStart, ...cEnd]),
                width: 2,
                material: new Cesium.PolylineDashMaterialProperty({
                    color: Cesium.Color.WHITE.withAlpha(0.85),
                    dashLength: 28.0
                }),
                clampToGround: true
            }
        });
    }

    initSharpener();
})();
