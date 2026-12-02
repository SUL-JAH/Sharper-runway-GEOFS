// ==UserScript==
// @name         GeoFS Runway & Taxiway Sharpener Only
// @author       Sulayman Jahangir
// @namespace    https://github.com
// @version      2.3
// @description  Draws crisp vector runways and taxiways from OSM without altering global terrain
// @match        https://www.geo-fs.com/geofs.php*
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    // Inject directly into the page context so Safari Userscripts can access window.geofs & Cesium
    const script = document.createElement('script');
    script.textContent = `(${runInPageContext.toString()})();`;
    (document.head || document.documentElement).appendChild(script);
    script.remove();

    function runInPageContext() {
        const fetchedAreas = [];
        const drawnWays = new Set();

        // Small status indicator so you can see what's happening on iPad
        const badge = document.createElement('div');
        badge.style.cssText = 'position:fixed;top:8px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,0.75);color:#0f0;font:11px monospace;padding:4px 8px;border-radius:4px;z-index:999999;pointer-events:none;';
        badge.textContent = 'RwySharpener: Waiting for GeoFS...';
        document.body.appendChild(badge);

        function initSharpener() {
            if (!window.geofs || !geofs.api || !geofs.api.viewer || !window.Cesium || !geofs.aircraft || !geofs.aircraft.instance) {
                setTimeout(initSharpener, 1000);
                return;
            }

            badge.textContent = 'RwySharpener: Connected! Scanning airport...';
            const viewer = geofs.api.viewer;

            setInterval(() => {
                const loc = geofs.aircraft.instance.llaLocation;
                if (!loc || loc.length < 2) return;

                const lat = loc[0];
                const lon = loc[1];
                const userPos = Cesium.Cartesian3.fromDegrees(lon, lat);

                const alreadyFetched = fetchedAreas.some(pos => Cesium.Cartesian3.distance(userPos, pos) < 12000);
                if (!alreadyFetched) {
                    fetchedAreas.push(userPos);
                    fetchAirportVectors(viewer, lat, lon);
                }
            }, 3000);
        }

        function fetchAirportVectors(viewer, lat, lon) {
            badge.textContent = 'RwySharpener: Fetching OSM vectors...';
            const delta = 0.12;
            const bbox = \`\${lat - delta},\${lon - delta},\${lat + delta},\${lon + delta}\`;
            const query = \`[out:json][timeout:15];(way["aeroway"="runway"](\${bbox});way["aeroway"="taxiway"](\${bbox});way["aeroway"="taxilane"](\${bbox}););out body;>;out skel qt;\`;

            fetch('https://overpass-api.de', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: 'data=' + encodeURIComponent(query)
            })
            .then(res => {
                if (!res.ok) throw new Error('HTTP ' + res.status);
                return res.json();
            })
            .then(data => {
                const count = renderAirportVectors(viewer, data);
                badge.textContent = \`RwySharpener: Rendered \${count} ways\`;
                setTimeout(() => { badge.style.display = 'none'; }, 5000);
            })
            .catch(err => {
                badge.style.color = '#ff5555';
                badge.textContent = 'RwySharpener Error: ' + err.message;
            });
        }

        function renderAirportVectors(viewer, data) {
            if (!data || !data.elements) return 0;

            const nodes = {};
            data.elements.forEach(el => {
                if (el.type === 'node') nodes[el.id] = [el.lon, el.lat];
            });

            let added = 0;
            data.elements.forEach(el => {
                if (el.type !== 'way' || !el.nodes || drawnWays.has(el.id)) return;
                drawnWays.add(el.id);

                const coords = [];
                el.nodes.forEach(nodeId => {
                    if (nodes[nodeId]) coords.push(...nodes[nodeId]);
                });
                if (coords.length < 4) return;

                const positions = Cesium.Cartesian3.fromDegreesArray(coords);
                const type = el.tags && el.tags.aeroway;

                if (type === 'runway') {
                    viewer.entities.add({
                        corridor: {
                            positions: positions,
                            width: parseFloat(el.tags.width) || 45,
                            material: Cesium.Color.fromCssColorString('#1e2126').withAlpha(0.92),
                            classificationType: Cesium.ClassificationType.TERRAIN
                        }
                    });
                    viewer.entities.add({
                        polyline: {
                            positions: positions,
                            width: 2.5,
                            material: new Cesium.PolylineDashMaterialProperty({
                                color: Cesium.Color.WHITE.withAlpha(0.95),
                                dashLength: 28.0
                            }),
                            clampToGround: true
                        }
                    });
                    added++;
                } else if (type === 'taxiway' || type === 'taxilane') {
                    viewer.entities.add({
                        corridor: {
                            positions: positions,
                            width: parseFloat(el.tags.width) || 18,
                            material: Cesium.Color.fromCssColorString('#2e323a').withAlpha(0.88),
                            classificationType: Cesium.ClassificationType.TERRAIN
                        }
                    });
                    viewer.entities.add({
                        polyline: {
                            positions: positions,
                            width: 2,
                            material: Cesium.Color.fromCssColorString('#f5c518').withAlpha(0.95),
                            clampToGround: true
                        }
                    });
                    added++;
                }
            });
            return added;
        }

        initSharpener();
    }
})();
