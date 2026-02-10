// js/script.js

// Utilise les objets globaux Pose, Camera, drawConnectors, drawLandmarks, POSE_CONNECTIONS

document.addEventListener('DOMContentLoaded', () => {
    // Configuration pour le seul test SQUAT
    const test = 'SQUAT';
    const filename = 'user_squat.json';
    const header = 'Positionne-toi pour le squat';

    const LM = {
        LEFT_SHOULDER: 11,
        RIGHT_SHOULDER: 12,
        LEFT_ELBOW: 13,
        LEFT_HIP: 23,
        RIGHT_HIP: 24,
        LEFT_KNEE: 25,
        RIGHT_KNEE: 26,
        LEFT_ANKLE: 27,
        RIGHT_ANKLE: 28
    };

    let measures = [];
    let pose;
    let camera;
    let facingMode = 'user'; // 'user' for front camera, 'environment' for rear

    // Références DOM
    const goToTestBtn     = document.getElementById('go-to-test');
    const stopTestBtn     = document.getElementById('stop-test');
    const switchCamBtn    = document.getElementById('switch-camera');
    const restartBtn      = document.getElementById('restart');
    const downloadBtn     = document.getElementById('download-results');
    const videoElement    = document.querySelector('.input_video');
    const canvasElement   = document.querySelector('.output_canvas');
    const canvasCtx       = canvasElement.getContext('2d');
    const liveAngleDiv    = document.getElementById('live-angle');
    const resultsList     = document.getElementById('results-list');
    const startPage       = document.getElementById('start-page');
    const testPage        = document.getElementById('test-page');
    const resultsPage     = document.getElementById('results-page');

    function updateHeader() {
        testPage.querySelector('h1').textContent = header;
    }

    function idbSet(store, key, value) {
        return new Promise((resolve, reject) => {
            const open = indexedDB.open('mobility-db', 1);
            open.onupgradeneeded = () => open.result.createObjectStore(store);
            open.onsuccess = () => {
                const db = open.result;
                const tx = db.transaction(store, 'readwrite');
                tx.objectStore(store).put(value, key);
                tx.oncomplete = () => { db.close(); resolve(); };
                tx.onerror = reject;
            };
            open.onerror = reject;
        });
    }

    function idbGet(store, key) {
        return new Promise((resolve, reject) => {
            const open = indexedDB.open('mobility-db', 1);
            open.onupgradeneeded = () => open.result.createObjectStore(store);
            open.onsuccess = () => {
                const db = open.result;
                const tx = db.transaction(store, 'readonly');
                const req = tx.objectStore(store).get(key);
                req.onsuccess = () => { db.close(); resolve(req.result); };
                req.onerror = reject;
            };
            open.onerror = reject;
        });
    }

    function initPose() {
        pose = new Pose({ locateFile: file => `https://cdn.jsdelivr.net/npm/@mediapipe/pose@0.5/${file}` });
        pose.setOptions({
            modelComplexity: 1,
            smoothLandmarks: true,
            enableSegmentation: false,
            minDetectionConfidence: 0.5,
            minTrackingConfidence: 0.5
        });
        pose.onResults(onResults);
    }

    function startTest() {
        measures = [];
        if (!pose) initPose();
        if (camera) camera.stop();
        camera = new Camera(videoElement, {
            onFrame: async () => await pose.send({ image: videoElement }),
            width: 640,
            height: 480,
            facingMode: facingMode
        });
        camera.start();
    }

    function stopTest() {
        if (camera) camera.stop();
        idbSet('mobility', filename, measures)
            .then(displayResults);
    }

    function onResults(results) {
        canvasCtx.save();
        canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
        canvasCtx.drawImage(results.image, 0, 0, canvasElement.width, canvasElement.height);

        if (results.poseLandmarks) {
            drawConnectors(canvasCtx, results.poseLandmarks, POSE_CONNECTIONS, { lineWidth: 4, color: 'blue' });
            drawLandmarks(canvasCtx, results.poseLandmarks, { color: 'blue', lineWidth: 2 });

            const entry = computeEntry(results.poseLandmarks);
            measures.push(entry);

            const labels = {
                knee_angle: 'Angle genou',
                hip_angle: 'Angle hanche'
            };

            const angleEntries = Object.entries(entry)
                .filter(([k]) => labels[k])
                .map(([k, v]) => `<tr><td>${labels[k]}</td><td style="text-align:right;">${v.toFixed(1)}°</td></tr>`)
                .join('');

            liveAngleDiv.innerHTML = `
                <table style="margin:auto;">
                    <tbody>
                        ${angleEntries}
                    </tbody>
                </table>
            `;
        }

        canvasCtx.restore();
    }

    function computeEntry(lm) {
        const ts = new Date();
        return { 
            ts,
            knee_angle: calculateAngle(lm[LM.LEFT_HIP], lm[LM.LEFT_KNEE], lm[LM.LEFT_ANKLE]),
            hip_angle: calculateAngle(lm[LM.LEFT_SHOULDER], lm[LM.LEFT_HIP], lm[LM.LEFT_KNEE])
        };
    }

    function calculateAngle(a, b, c) {
        const v1 = { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
        const v2 = { x: c.x - b.x, y: c.y - b.y, z: c.z - b.z };
        const dot = v1.x * v2.x + v1.y * v2.y + v1.z * v2.z;
        const mag1 = Math.hypot(v1.x, v1.y, v1.z);
        const mag2 = Math.hypot(v2.x, v2.y, v2.z);
        return Math.acos(Math.max(-1, Math.min(1, dot / (mag1 * mag2)))) * 180 / Math.PI;
    }

    function computeScoreSquat(data) {
        const kneeRef = 30, hipRef = 50, sigma = 30;
        let best = 0;
        data.forEach(f => {
            const ek = Math.abs(kneeRef - f.knee_angle);
            const eh = Math.abs(hipRef - f.hip_angle);
            const sk = 10 * Math.exp(-ek*ek/(2*sigma*sigma));
            const sh = 10 * Math.exp(-eh*eh/(2*sigma*sigma));
            best = Math.max(best, (sk + sh)/2);
        });
        return best;
    }

    async function displayResults() {
        const squat = await idbGet('mobility', filename) || [];
        const scoreSquat = computeScoreSquat(squat) * 10;

        resultsList.innerHTML = `
            <h2>Score Squat</h2>
            <p>${scoreSquat.toFixed(1)} / 100</p>
        `;

        testPage.classList.remove('active');
        resultsPage.classList.add('active');
    }

    // Événements
    goToTestBtn.addEventListener('click', () => {
        startPage.classList.remove('active');
        testPage.classList.add('active');
        updateHeader();
        startTest();
    });

    switchCamBtn.addEventListener('click', () => {
        facingMode = facingMode === 'user' ? 'environment' : 'user';
        startTest();
    });

    stopTestBtn.addEventListener('click', stopTest);

    restartBtn.addEventListener('click', () => {
        resultsPage.classList.remove('active');
        startPage.classList.add('active');
        measures = [];
    });

    downloadBtn.addEventListener('click', async () => {
        const generatedAt = new Date();
        const data = {
            generated_at: generatedAt,
            squat: await idbGet('mobility', filename) || []
        };
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const formattedDate = generatedAt.toISOString().replace(/:/g, '-').split('.')[0];
        a.download = `mobility_results_${formattedDate}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    });
});
