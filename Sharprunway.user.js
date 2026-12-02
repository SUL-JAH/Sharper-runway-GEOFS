// ==UserScript==
// @name         GeoFS Runway & Taxiway Sharpener Only
// @author       Sulayman Jahangir 
// @namespace    https://github.com
// @version      1.0
// @description  Draws crisp vector runways and OSM taxiways without altering global terrain
// @match        https://www.geo-fs.com/geofs.php*
// @grant        GM_xmlhttpRequest
// @connect      overpass-api.de
// ==/UserScript==

(function() {
    'use strict';

    const RENDER_DISTANCE_METERS = 20000; // 20km radius for runways & taxiways
    const renderedRunways = new Set();
    const fetchedAreas = [];

    function initSharpener() {
        if (!window.geofs || !geofs.api || !geofs.api.viewer || !geofs.runways || !window.Cesium) {
            setTimeout(initSharpener, 1000);
            return;
        }

        const viewer = geofs.api.viewer;

        setInterval(() => {
            if (!geofs.aircraft || !geofs.aircraft.instance || !geofs.aircraft.instance.llaLocation) return;

            const [lat, lon] = geofs.aircraft.instance.llaLocation;
            const userPos = Cesium.Cartesian3.fromDegrees(lon, lat);

            // 1. Draw Crisp Runways from GeoFS database
            Object.entries(geofs.runways).forEach(([id, rwy]) => {
                if (!rwy.location || renderedRunways.has(id)) return;

                const rwyPos = Cesium.Cartesian3.fromDegrees(rwy.location[1], rwy.location[0]);
                if (Cesium.Cartesian3.distance(userPos, rwyPos) <= RENDER_DISTANCE_METERS) {
                    drawCrispRunway(viewer, rwy);
                    renderedRunways.add(id);
                }
            });

            // 2. Fetch & Draw Taxiways from OpenStreetMap if we moved > 12km from last fetch
            const alreadyFetched = fetchedAreas.some(pos => Cesium.Cartesian3.distance(userPos, pos) < 12000);
            if (!alreadyFetched) {
                fetchedAreas.push(userPos);
                fetchAndDrawTaxiways(viewer, lat, lon);
            }
        }, 3500);
    }

    function drawCrispRunway(viewer, rwy) {
        const lat = rwy.location[0];
        const lon = rwy.location[1];
        const headingRad = Cesium.Math.toRadians(rwy.heading || 0);
        const halfL = (rwy.length || 2000) / 2;
        const halfW = (rwy.width || 45) / 2;

        const metersPerDegLat = 111320;
        const metersPerDegLon = 111320 * Math.cos(Cesium.Math.toRadians(lat));
        const cosH = Math.cos(headingRad);
        const sinH = Math.sin(headingRad);

        function getOffsetCoord(forward, right) {
            const dNorth = forward * cosH - right * sinH;
            const dEast = forward * sinH + right * cosH;
            return [
                lon + (dEast / metersPerDegLon),
                lat + (dNorth / metersPerDegLat)
            ];
        }

        const corners = [
            ...getOffsetCoord(halfL, -halfW),
            ...getOffsetCoord(halfL, halfW),
            ...getOffsetCoord(-halfL, halfW),
            ...getOffsetCoord(-halfL, -halfW)
        ];

        const startLine = getOffsetCoord(halfL * 0.92, 0);
        const endLine = getOffsetCoord(-halfL * 0.92, 0);

        // Runway Asphalt
        viewer.entities.add({
            polygon: {
                hierarchy: Cesium.Cartesian3.fromDegreesArray(corners),
                material: Cesium.Color.fromCssColorString('#22252a').withAlpha(0.92),
                classificationType: Cesium.ClassificationType.TERRAIN
            }
        });

        // Runway White Centerline
        viewer.entities.add({
            polyline: {
                positions: Cesium.Cartesian3.fromDegreesArray([...startLine, ...endLine]),
                width: 2.5,
                material: new Cesium.PolylineDashMaterialProperty({
                    color: Cesium.Color.WHITE.withAlpha(0.95),
                    dashLength: 24.0
                }),
                clampToGround: true
            }
        });
    }

    function fetchAndDrawTaxiways(viewer, lat, lon) {
        // ~15km bounding box around aircraft
        const delta = 0.14;
        const bbox = `${lat - delta},${lon - delta},${lat + delta},${lon + delta}`;
        const query = `[out:json][timeout:15];(way["aeroway"="taxiway"](${bbox});way["aeroway"="taxilane"](${bbox}););out body;>;out skel qt;`;

        GM_xmlhttpRequest({
            method: 'POST',
            url: 'https://overpass-api.de',
            data: 'data=' + encodeURIComponent(query),
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            onload: function(response) {
                if (response.status !== 200) return;
                try {
                    const data = JSON.parse(response.responseText);
                    renderTaxiwayData(viewer, data);
                } catch (e) {
                    console.warn('Taxiway parse error:', e);
                }
            }
        });
    }

    function renderTaxiwayData(viewer, data) {
        const nodes = {};
        data.elements.forEach(el => {
            if (el.type === 'node') nodes[el.id] = [el.lon, el.lat];
        });

        data.elements.forEach(el => {
            if (el.type === 'way' && el.nodes) {
                const coords = [];
                el.nodes.forEach(nodeId => {
                    if (nodes[nodeId]) coords.push(...nodes[nodeId]);
                });

                if (coords.length < 4) return;
                const positions = Cesium.Cartesian3.fromDegreesArray(coords);

                // 1. Paved Taxiway Base
                viewer.entities.add({
                    polyline: {
                        positions: positions,
                        width: 14,
                        material: Cesium.Color.fromCssColorString('#32363e').withAlpha(0.88),
                        clampToGround: true
                    }
                });

                // 2. Crisp Yellow Taxiway Centerline
                viewer.entities.add({
                    polyline: {
                        positions: positions,
                        width: 2,
                        material: Cesium.Color.fromCssColorString('#f5c518').withAlpha(0.95),
                        clampToGround: true
                    }
                });
            }
        });
    }

    initSharpener();
})();
