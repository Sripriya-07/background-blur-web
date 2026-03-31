const video = document.getElementById("video");
const outputCanvas = document.getElementById("outputCanvas");
const loadingOverlay = document.getElementById("loading");
const errorMsg = document.getElementById("errorMsg");
const startStopBtn = document.getElementById("startStopBtn");
const blurRange = document.getElementById("blurRange");
const blurValue = document.getElementById("blurValue");
let streaming = false;
let cameraStream = null;
let faceDetection = null;
let activeDetections = [];
const ctx = outputCanvas.getContext("2d");

// Set rendering resolution multiplier to reduce load and improve fps.
const FOV_SCALE = 0.6;

function setStatus(message, isError = false) {
  if (!message) {
    errorMsg.classList.add("hidden");
    return;
  }

  errorMsg.textContent = message;
  errorMsg.classList.remove("hidden");
  if (isError) {
    errorMsg.classList.add("error");
  } else {
    errorMsg.classList.remove("error");
  }
}

function showLoading(show) {
  loadingOverlay.classList.toggle("hidden", !show);
}

async function initModel() {
  if (faceDetection) return;

  showLoading(true);
  faceDetection = new FaceDetection({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_detection@0.4/${file}`,
  });

  faceDetection.setOptions({
    model: "short", // fast mode; try "full" if you want more accuracy.
    minDetectionConfidence: 0.65,
  });

  faceDetection.onResults((results) => {
    activeDetections = results.detections || [];
  });

  try {
    await faceDetection.initialize();
  } catch (err) {
    setStatus("Face detection model failed to load. Please check your network.", true);
    console.error(err);
  } finally {
    showLoading(false);
  }
}

function resizeCanvasToVideo() {
  const width = video.videoWidth;
  const height = video.videoHeight;

  if (width === 0 || height === 0) return;

  const scaledWidth = Math.floor(width * FOV_SCALE);
  const scaledHeight = Math.floor(height * FOV_SCALE);

  outputCanvas.width = width;
  outputCanvas.height = height;

  return { width, height, scaledWidth, scaledHeight };
}

function getFaceBoxes(width, height) {
  const boxes = [];

  activeDetections.forEach((det) => {
    if (!det.boundingBox) return;

    const b = det.boundingBox;
    const x1 = Math.max(0, (b.xCenter - b.width / 2) * width);
    const y1 = Math.max(0, (b.yCenter - b.height / 2) * height);
    const w = Math.min(width - x1, b.width * width);
    const h = Math.min(height - y1, b.height * height);

    boxes.push({ x: x1, y: y1, w, h });
  });

  return boxes;
}

function drawFrame() {
  if (!streaming) return;
  if (video.readyState < 2) {
    requestAnimationFrame(drawFrame);
    return;
  }

  const dims = resizeCanvasToVideo();
  if (!dims) {
    requestAnimationFrame(drawFrame);
    return;
  }

  const { width, height } = dims;

  // draw blur background first
  ctx.save();
  ctx.filter = `blur(${blurRange.value}px)`;
  ctx.drawImage(video, 0, 0, width, height);
  ctx.restore();

  // draw clear face region on top
  const faceBoxes = getFaceBoxes(width, height);

  faceBoxes.forEach(({ x, y, w, h }) => {
    const padding = Math.max(20, Math.min(w, h) * 0.3);
    const fx = Math.max(0, x - padding);
    const fy = Math.max(0, y - padding);
    const fw = Math.min(width - fx, w + padding * 2);
    const fh = Math.min(height - fy, h + padding * 2);

    ctx.save();
    ctx.beginPath();
    ctx.ellipse(fx + fw / 2, fy + fh / 2, fw / 2, fh / 2, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(video, 0, 0, width, height);
    ctx.restore();
  });

  requestAnimationFrame(drawFrame);
}

async function processDetectionLoop() {
  if (!streaming || !faceDetection) return;

  try {
    await faceDetection.send({ image: video });
  } catch (err) {
    console.error("Face detection error", err);
  }

  setTimeout(processDetectionLoop, 33); // ~30 Hz detection, can be adjusted
}

async function startCamera() {
  setStatus("");
  showLoading(true);

  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user" },
      audio: false,
    });

    video.srcObject = cameraStream;

    await video.play();

    streaming = true;
    startStopBtn.textContent = "Stop Camera";
    startStopBtn.disabled = false;

    await initModel();
    requestAnimationFrame(drawFrame);
    processDetectionLoop();
  } catch (err) {
    const message =
      err.name === "NotAllowedError" || err.name === "PermissionDeniedError"
        ? "Camera access was denied. Please allow camera permission and refresh."
        : "Unable to start camera: " + (err.message || err);
    setStatus(message, true);
    console.error(err);
  } finally {
    showLoading(false);
  }
}

function stopCamera() {
  streaming = false;

  if (cameraStream) {
    cameraStream.getTracks().forEach((track) => track.stop());
    cameraStream = null;
  }

  video.srcObject = null;
  startStopBtn.textContent = "Start Camera";
  setStatus("Camera stopped.");
}

startStopBtn.addEventListener("click", async () => {
  if (streaming) {
    stopCamera();
  } else {
    startStopBtn.disabled = true;
    await startCamera();
  }
});

blurRange.addEventListener("input", () => {
  blurValue.textContent = blurRange.value;
});

// Optional start automatically if screen width allows.
if (window.innerWidth >= 340) {
  startStopBtn.click();
}
