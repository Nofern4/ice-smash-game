// อ้างอิงอิลิเมนต์ต่างๆ จากหน้าเว็บ
const btnStart = document.getElementById('btn-start');
const video = document.getElementById('webcam');
const placeholderScreen = document.getElementById('placeholder-screen');
const errorCard = document.getElementById('error-message');
const errorText = document.getElementById('error-text');
const cameraSelectContainer = document.getElementById('camera-select-container');
const cameraSelect = document.getElementById('camera-select');

// อิลิเมนต์สำหรับตรวจจับมือ (Hand Tracking)
const handCanvas = document.getElementById('hand-canvas');
const handCtx = handCanvas.getContext('2d');
const handTrackingContainer = document.getElementById('hand-tracking-container');
const toggleHandTracking = document.getElementById('toggle-hand-tracking');

let mediaStream = null;
let webcamTimeout = null;

// สถานะและตัวแปรสำหรับระบบตรวจจับมือ
let isHandTrackingActive = false;
let handsModel = null;
let particleList = [];

// รีเซ็ตสถานะหน้าจอ UI กลับเป็นแบบเริ่มต้น
function resetUIState() {
    // ซ่อนวิดีโอและแคนวาสมือ
    video.style.display = 'none';
    handCanvas.style.display = 'none';
    
    // แสดงหน้าปกกล้องเริ่มต้น
    placeholderScreen.classList.remove('hidden');
    
    // รีเซ็ตสไตล์ปุ่มเริ่มใช้งานกลับเป็นสีเขียวเริ่มต้น
    btnStart.disabled = false;
    btnStart.innerHTML = '<span class="btn-icon">🟢</span> เปิดกล้องวิเศษ';
    btnStart.style.backgroundColor = '';
    btnStart.style.boxShadow = '';
}

// ฟังก์ชันสำหรับปิดสตรีมกล้องปัจจุบันและรีเซ็ต UI
function stopCurrentStream() {
    if (webcamTimeout) {
        clearTimeout(webcamTimeout);
        webcamTimeout = null;
    }
    
    // หยุดระบบตรวจจับมือและล้างค่าแคนวาส
    stopHandTracking();
    
    if (mediaStream) {
        mediaStream.getTracks().forEach(track => track.stop());
        mediaStream = null;
    }
    video.srcObject = null;

    // คืนค่า UI กลับเป็นค่าเริ่มต้น
    resetUIState();
}

// ฟังก์ชันครอบ getUserMedia ที่รองรับการป้องกันการเปิดกล้องค้างคา (Timeout)
async function getUserMediaWithTimeout(constraints, timeoutMs = 8000) {
    let timeoutId;
    const timeoutPromise = new Promise((_, reject) => {
        timeoutId = setTimeout(() => {
            reject(new Error("TimeoutError"));
        }, timeoutMs);
    });

    try {
        const stream = await Promise.race([
            navigator.mediaDevices.getUserMedia(constraints),
            timeoutPromise
        ]);
        clearTimeout(timeoutId);
        return stream;
    } catch (err) {
        clearTimeout(timeoutId);
        throw err;
    }
}

// ฟังก์ชันสำหรับเปิดกล้องเว็บแคม
async function startWebcam(targetDeviceId = null) {
    // ปิดการใช้งานกล้องเดิมและรีเซ็ตหน้าจอชั่วคราว
    stopCurrentStream();

    // ซ่อนกล่องข้อผิดพลาดก่อนเริ่มทำงานใหม่
    errorCard.classList.add('hidden');

    // ตรวจสอบความปลอดภัยของ Context (ต้องใช้ localhost/127.0.0.1 หรือ HTTPS เท่านั้น)
    if (window.isSecureContext === false) {
        showError("เบราว์เซอร์บล็อกการเปิดกล้องเพราะเข้าเว็บแบบไม่ปลอดภัยจ้า! หนูๆ ต้องพิมพ์เปิดเว็บด้วยลิงก์ http://localhost:8000 หรือ http://127.0.0.1:8000 นะ (ห้ามดับเบิลคลิกเปิดไฟล์ file:/// ตรงๆ จ้า)");
        return;
    }

    // ตรวจสอบว่าเบราว์เซอร์รองรับ getUserMedia หรือไม่
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        showError("เบราว์เซอร์นี้ไม่รองรับการเปิดกล้องถ่ายภาพจ้า ลองใช้ Chrome หรือ Safari ตัวล่าสุดดูนะ!");
        return;
    }

    try {
        // ขอสิทธิ์และเปิดใช้งานเฉพาะวิดีโอ (ไม่ใช้เสียงเพื่อหลีกเลี่ยงเสียงหอน)
        const constraints = {
            video: {
                width: { ideal: 640 },
                height: { ideal: 480 },
                ...(targetDeviceId ? { deviceId: { exact: targetDeviceId } } : { facingMode: "user" })
            },
            audio: false
        };

        // แสดงสัญลักษณ์โหลดชั่วคราว
        btnStart.disabled = true;
        btnStart.innerHTML = '<span class="btn-icon">⏳</span> กำลังเชื่อมต่อกล้อง...';

        try {
            // 1. ลองเปิดกล้องตามที่กำหนด
            mediaStream = await getUserMediaWithTimeout(constraints, 8000);
        } catch (initialError) {
            // หากผู้ใช้จงใจเลือกจากเมนูแล้วเปิดไม่ได้ ให้โยนข้อผิดพลาดทันที (ไม่ต้องพยายามสลับกล้องอื่นให้เอง)
            if (targetDeviceId) {
                throw initialError;
            }

            console.warn("ไม่สามารถเปิดกล้องหลักได้ กำลังสแกนหาอุปกรณ์กล้องตัวอื่น...", initialError);
            
            try {
                // 2. ค้นหารายชื่อกล้องทั้งหมดในเครื่องเพื่อเป็นทางเลือกสำรอง
                const devices = await navigator.mediaDevices.enumerateDevices();
                const videoDevices = devices.filter(device => device.kind === 'videoinput');
                
                if (videoDevices.length > 0) {
                    // วนลูปทดสอบเปิดกล้องทีละตัว
                    for (const device of videoDevices) {
                        const label = device.label.toLowerCase();
                        
                        // ข้ามกล้องสแกนใบหน้า (IR) หรือกล้องจำลอง (Virtual)
                        if (label.includes('ir') || label.includes('virtual') || label.includes('lumi')) {
                            console.log(`ข้ามอุปกรณ์ชนิดพิเศษ: ${device.label}`);
                            continue;
                        }
                        
                        try {
                            mediaStream = await getUserMediaWithTimeout({
                                video: { 
                                    width: { ideal: 640 },
                                    height: { ideal: 480 },
                                    deviceId: { exact: device.deviceId } 
                                }
                            }, 6000);
                            console.log(`เชื่อมต่อสำเร็จกับกล้อง: ${device.label}`);
                            targetDeviceId = device.deviceId; // เก็บ ID ที่ต่อได้
                            break; // เชื่อมต่อสำเร็จแล้ว ออกจากลูป
                        } catch (deviceError) {
                            console.error(`ไม่สามารถเปิดกล้อง ${device.label} ได้:`, deviceError);
                        }
                    }
                }
                
                // 3. ถ้ายังเปิดไม่ได้ ให้ลองทดสอบเปิดกล้องอะไรก็ได้ที่เหลืออยู่แบบบังคับ (Force)
                if (!mediaStream && videoDevices.length > 0) {
                    for (const device of videoDevices) {
                        try {
                            mediaStream = await getUserMediaWithTimeout({
                                video: { 
                                    width: { ideal: 640 },
                                    height: { ideal: 480 },
                                    deviceId: { exact: device.deviceId } 
                                }
                            }, 6000);
                            console.log(`เปิดกล้องสำเร็จ (Force mode): ${device.label}`);
                            targetDeviceId = device.deviceId;
                            break;
                        } catch (err) {
                            // ลองตัวถัดไป
                        }
                    }
                }
            } catch (scanError) {
                console.error("เกิดข้อผิดพลาดในการตรวจสอบรายชื่อกล้อง:", scanError);
            }
        }

        // ตรวจสอบว่าหลังจากทำทุกวิถีทางแล้ว ได้รับสตรีมมาหรือไม่
        if (!mediaStream) {
            throw new Error("ไม่สามารถเชื่อมต่อกับกล้องตัวใดในเครื่องได้เลย");
        }

        // กำหนดข้อมูลสตรีมลงในแท็ก video
        video.srcObject = mediaStream;

        // ตั้งเวลา Timeout (6 วินาที) เผื่อในกรณีที่เบราว์เซอร์ต่อกล้องได้ แต่ไม่มีภาพส่งออกมา (ทำให้ค้างที่ขั้นตอนโหลดภาพ)
        webcamTimeout = setTimeout(() => {
            console.warn("การตอบสนองของกล้องใช้เวลานานเกินไป (Timeout)");
            stopCurrentStream();
            handleCameraError(new Error("TimeoutError"));
        }, 6000);

        // เมื่อโหลดข้อมูลภาพมาเรียบร้อยแล้ว ให้เริ่มเล่นวิดีโอและสลับการแสดงผลหน้าจอ
        video.onloadedmetadata = () => {
            // เคลียร์เวลานับถอยหลังเมื่อกล้องสามารถส่งภาพได้สำเร็จ
            if (webcamTimeout) {
                clearTimeout(webcamTimeout);
                webcamTimeout = null;
            }

            video.play();
            // ซ่อนภาพหน้าปกกล้อง และแสดงแท็กวิดีโอ
            placeholderScreen.classList.add('hidden');
            video.style.display = 'block';

            // อัปเดตสถานะปุ่ม
            btnStart.disabled = false;
            btnStart.innerHTML = '<span class="btn-icon">📸</span> กล้องกำลังทำงานจ้า';
            btnStart.style.backgroundColor = '#3498db'; // เปลี่ยนสีปุ่มเป็นสีฟ้าเมื่อเปิดกล้องแล้ว
            btnStart.style.boxShadow = '0 8px 0px #2980b9, 0 15px 20px rgba(52, 152, 219, 0.3)';

            // ดึงรายชื่อกล้องทั้งหมดมาอัปเดตใส่ Dropdown
            updateCameraSelector(targetDeviceId);

            // แสดงส่วนควบคุมระบบตรวจจับมือ
            handTrackingContainer.classList.remove('hidden');

            // เริ่มระบบตรวจจับมือถ้าเปิดเช็คบ็อกซ์ไว้
            if (toggleHandTracking.checked) {
                startHandTracking();
            }
        };

    } catch (error) {
        console.error("Camera Error:", error);
        stopCurrentStream();
        // แสดงข้อความผิดพลาดที่เหมาะสมเมื่อไม่ได้รับการอนุญาต หรือหาเครื่องมือไม่พบ
        handleCameraError(error);
        
        // ค้นหารายชื่อกล้องมาแสดงเพื่อให้สามารถกดเลือกตัวอื่นๆ ได้หากมีสิทธิ์แล้ว
        updateCameraSelector(targetDeviceId);
    }
}

// ฟังก์ชันสำหรับดึงรายการกล้องทั้งหมดมาใส่ในกล่อง Dropdown
async function updateCameraSelector(activeDeviceId = null) {
    try {
        // ตรวจสอบสิทธิ์ก่อนสแกนเพื่อป้องกันหน้าเว็บเรียกขอสิทธิ์โดยไม่จำเป็น
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoDevices = devices.filter(device => device.kind === 'videoinput');

        // ล้างตัวเลือกเก่าออกให้หมดก่อน
        cameraSelect.innerHTML = '';

        if (videoDevices.length > 0) {
            videoDevices.forEach(device => {
                const option = document.createElement('option');
                option.value = device.deviceId;
                // ถ้าไม่มีป้ายชื่อให้ใช้ชื่อเริ่มต้นที่สร้างขึ้นมา
                option.textContent = device.label || `กล้องตัวที่ ${cameraSelect.options.length + 1} (ไอดี: ${device.deviceId.substring(0, 6)}...)`;
                
                // ตรวจสอบเพื่อเลือกกล้องตัวที่กำลังใช้งานอยู่
                if (activeDeviceId && device.deviceId === activeDeviceId) {
                    option.selected = true;
                } else if (!activeDeviceId && mediaStream) {
                    const activeTrack = mediaStream.getVideoTracks()[0];
                    if (activeTrack) {
                        const settings = activeTrack.getSettings();
                        if (settings && settings.deviceId === device.deviceId) {
                            option.selected = true;
                        }
                    }
                }
                cameraSelect.appendChild(option);
            });

            // แสดงกล่องเลือกกล้อง
            cameraSelectContainer.classList.remove('hidden');
        } else {
            cameraSelectContainer.classList.add('hidden');
        }
    } catch (err) {
        console.error("ไม่สามารถดึงข้อมูลรายการกล้องได้:", err);
    }
}

// ฟังก์ชันสำหรับแยกแยะประเภท Error และแสดงผลให้เด็กๆ เข้าใจง่าย
function handleCameraError(error) {
    let friendlyMessage = "เกิดข้อผิดพลาดแปลกๆ ขึ้น ลองกดรีเฟรชหน้าเว็บดูอีกรอบนะจ๊ะ";

    if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
        friendlyMessage = "หนูๆ ยังไม่ได้อนุญาตให้เว็บเข้าถึงกล้องเลยจ้า! ลองมองหารูปลูกกุญแจ หรือรูปกล้องที่แถบที่อยู่เว็บด้านบน (Address Bar) แล้วเลือก 'อนุญาต (Allow)' ดูนะจ๊ะ";
    } else if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
        friendlyMessage = "โอ๊ะโอ... ไม่พบกล้องถ่ายภาพบนคอมพิวเตอร์หรือโทรศัพท์เครื่องนี้จ้า ลองตรวจสอบการเชื่อมต่อสายกล้องดูนะ!";
    } else if (error.name === 'NotReadableError' || error.name === 'TrackStartError') {
        friendlyMessage = "ดูเหมือนว่ากล้องตัวนี้จะถูกโปรแกรมอื่นใช้งานอยู่ หรือถูกล็อกการเข้าถึงจ้า ลองปิดโปรแกรมอื่นแล้วลองใหม่ หรือเลือกสลับใช้กล้องตัวอื่นจากเมนูด้านล่างดูนะจ๊ะ";
    } else if (error.name === 'OverconstrainedError') {
        friendlyMessage = "อุ๊ย! กล้องของคุณไม่สามารถตั้งความละเอียดภาพตามที่ระบบต้องการได้จ้า";
    } else if (error.name === 'TimeoutError' || error.message === 'TimeoutError') {
        friendlyMessage = "กล้องเชื่อมต่อช้าเกินไปและไม่สามารถส่งภาพออกมาได้จ้า อาจเป็นเพราะตัวกล้องค้างหรือถูกแอปอื่นบล็อกอยู่ ลองเลือกสลับใช้กล้องตัวอื่นจากเมนูด้านล่างนะจ๊ะ";
    }

    showError(friendlyMessage);
}

// ฟังก์ชันแสดงการ์ดข้อผิดพลาด
function showError(message) {
    errorText.textContent = message;
    errorCard.classList.remove('hidden');
    
    // ซ่อนวิดีโอและแสดงภาพหน้าปกกล้องเหมือนเดิม
    video.style.display = 'none';
    placeholderScreen.classList.remove('hidden');
}

// ==========================================
// ส่วนขยาย: ระบบตรวจจับมือ (MediaPipe Hands)
// ==========================================

// เริ่มต้นโหลดคลาสตัวโมเดลตรวจจับมือ
function initHandsModel() {
    if (handsModel) return;

    if (typeof Hands === 'undefined') {
        console.error("ไม่พบไลบรารี MediaPipe Hands!");
        showError("ไม่สามารถโหลดระบบวิเคราะห์มือวิเศษได้จ้า (กรุณาเชื่อมต่ออินเทอร์เน็ตด้วยนะจ๊ะ)");
        return;
    }

    try {
        handsModel = new Hands({
            locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
        });

        handsModel.setOptions({
            maxNumHands: 2,
            modelComplexity: 1,
            minDetectionConfidence: 0.5,
            minTrackingConfidence: 0.5
        });

        handsModel.onResults(onHandResults);
        console.log("เริ่มต้นระบบโมเดลวิเคราะห์มือสำเร็จจ้า!");
    } catch (e) {
        console.error("โมเดลตรวจจับล้มเหลว:", e);
    }
}

// เริ่มเปิดโหมดตรวจจับมือและตั้งค่าแคนวาส
function startHandTracking() {
    if (!handsModel) {
        initHandsModel();
    }
    if (!handsModel) return; // โมเดลไม่พร้อมใช้งาน
    
    isHandTrackingActive = true;
    handCanvas.style.display = 'block';
    
    // ปรับขนาดแคนวาสให้พอดีกับภาพวิดีโอ
    adjustCanvasSize();
    
    // เริ่มต้นลูปส่งเฟรมประมวลผล
    processVideoFrame();
}

// ปิดการประมวลผลตรวจจับมือ
function stopHandTracking() {
    isHandTrackingActive = false;
    handCanvas.style.display = 'none';
    
    // เคลียร์แคนวาสและเอฟเฟกต์ที่ค้างอยู่
    handCtx.clearRect(0, 0, handCanvas.width, handCanvas.height);
    particleList = [];
}

// ฟังก์ชันปรับขนาดแคนวาสให้เท่ากับวิดีโอตัวหลัก
function adjustCanvasSize() {
    if (video.videoWidth) {
        handCanvas.width = video.videoWidth;
        handCanvas.height = video.videoHeight;
    }
}

// ลูปการส่งภาพเฟรมวิดีโอไปประมวลผล
async function processVideoFrame() {
    if (!mediaStream || video.paused || video.ended || !isHandTrackingActive || !handsModel) {
        return;
    }

    try {
        await handsModel.send({ image: video });
    } catch (err) {
        console.error("เกิดข้อผิดพลาดขณะวิเคราะห์ภาพกล้อง:", err);
    }

    // ทำงานต่อเนื่องในเฟรมถัดไป
    if (isHandTrackingActive) {
        requestAnimationFrame(processVideoFrame);
    }
}

// ฟังก์ชันรับผลลัพธ์การตรวจจับมือและวาดกราฟิกโครงสร้างกระดูกมือ
function onHandResults(results) {
    if (!isHandTrackingActive) return;

    // ล้างหน้าจอแคนวาสเดิม
    handCtx.clearRect(0, 0, handCanvas.width, handCanvas.height);

    // ปรับขนาดให้เท่ากับวิดีโอปัจจุบันเสมอเผื่อหน้าจอมีขนาดที่เปลี่ยนไป
    if (handCanvas.width !== video.videoWidth || handCanvas.height !== video.videoHeight) {
        adjustCanvasSize();
    }

    // วาดเมื่อมีการตรวจเจอมือ
    if (results.multiHandLandmarks) {
        for (const landmarks of results.multiHandLandmarks) {
            // 1. วาดเส้นขึงโครงสร้างกระดูก (Cyberpunk Neon Cyan)
            drawConnectorsCustom(landmarks);

            // 2. วาดจุดข้อต่อต่างๆ (Glowing Neon Pink + White Core)
            drawLandmarksCustom(landmarks);

            // 3. ปล่อยพลังวิเศษประกายสายรุ้งที่ปลายนิ้วชี้ (Landmark ลำดับ 8 คือปลายนิ้วชี้)
            spawnFingertipParticles(landmarks[8]);
        }
    }

    // 4. วาดและเคลื่อนที่อนุภาคพลังประกายวิเศษ (Particles)
    updateAndDrawParticles();
}

// ฟังก์ชันสำหรับวาดเส้นกระดูกเชื่อมต่อด้วยสไตล์เส้นเรืองแสง (Neon Cyan)
function drawConnectorsCustom(landmarks) {
    if (typeof HAND_CONNECTIONS === 'undefined') return;

    handCtx.save();
    handCtx.lineWidth = 4;
    handCtx.lineCap = 'round';
    
    // ตั้งค่าแสงเรืองแสงสีฟ้า
    handCtx.strokeStyle = '#00f0ff';
    handCtx.shadowColor = '#00f0ff';
    handCtx.shadowBlur = 10;

    for (const connection of HAND_CONNECTIONS) {
        const start = landmarks[connection[0]];
        const end = landmarks[connection[1]];

        if (start && end) {
            handCtx.beginPath();
            handCtx.moveTo(start.x * handCanvas.width, start.y * handCanvas.height);
            handCtx.lineTo(end.x * handCanvas.width, end.y * handCanvas.height);
            handCtx.stroke();
        }
    }
    handCtx.restore();
}

// ฟังก์ชันวาดวงกลมตามจุดข้อต่อด้วยสีชมพูเรืองแสงนีออน (Neon Pink)
function drawLandmarksCustom(landmarks) {
    handCtx.save();
    
    // ตั้งค่าแสงเรืองแสงสีชมพู
    handCtx.shadowColor = '#ff0077';
    handCtx.shadowBlur = 8;
    
    for (let i = 0; i < landmarks.length; i++) {
        const lm = landmarks[i];
        
        // จุดที่ปลายนิ้วให้ขนาดใหญ่ขึ้นเพื่อความน่ารักเด่นชัด (ปลายนิ้วคือ 4, 8, 12, 16, 20)
        const isTip = [4, 8, 12, 16, 20].includes(i);
        const radius = isTip ? 7 : 4.5;
        const color = isTip ? '#ff0055' : '#ff3388';

        handCtx.beginPath();
        handCtx.arc(lm.x * handCanvas.width, lm.y * handCanvas.height, radius, 0, 2 * Math.PI);
        handCtx.fillStyle = color;
        handCtx.fill();
        
        // วาดเส้นรอบวงขอบสีขาวเพื่อความคมชัดมีมิติ
        handCtx.lineWidth = 1.5;
        handCtx.strokeStyle = '#ffffff';
        handCtx.stroke();
    }
    handCtx.restore();
}

// ฟังก์ชันสร้างประกายวิเศษ (Particles) กระจายออกจากตำแหน่งปลายนิ้วชี้
function spawnFingertipParticles(tipLandmark) {
    if (!tipLandmark) return;

    const x = tipLandmark.x * handCanvas.width;
    const y = tipLandmark.y * handCanvas.height;

    // รายชื่อสีประกายแฟนตาซี
    const colors = ['#f1c40f', '#e67e22', '#e74c3c', '#9b59b6', '#3498db', '#2ecc71', '#ff0077', '#00f0ff'];

    // สุ่มสร้างประกายไฟ 2 อนุภาคต่อเฟรม
    for (let i = 0; i < 2; i++) {
        const color = colors[Math.floor(Math.random() * colors.length)];
        particleList.push({
            x: x,
            y: y,
            vx: (Math.random() - 0.5) * 4.5,            // ทิศทางกระจายแกน X
            vy: (Math.random() - 0.5) * 3 - 2,          // ทิศทางลอยขึ้นข้างบนแกน Y
            size: Math.random() * 6 + 4,                 // สุ่มขนาด
            alpha: 1,                                    // ความทึบแสงเริ่มต้น
            decay: Math.random() * 0.035 + 0.015,        // อัตราจางหาย
            color: color,
            style: Math.random() > 0.4 ? 'star' : 'circle' // สุ่มสไตล์เป็นดาวระยิบระยับหรือวงกลม
        });
    }
}

// อัปเดตตำแหน่งและระบายสีประกายเวทมนตร์
function updateAndDrawParticles() {
    handCtx.save();
    
    // กรองเอาเฉพาะประกายที่ยังมองเห็นอยู่
    particleList = particleList.filter(p => p.alpha > 0);

    for (const p of particleList) {
        // ขยับจุดตามความเร็วแรงเฉื่อย
        p.x += p.vx;
        p.y += p.vy;
        p.alpha -= p.decay;
        
        handCtx.globalAlpha = Math.max(0, p.alpha);
        handCtx.shadowColor = p.color;
        handCtx.shadowBlur = 8;
        handCtx.fillStyle = p.color;

        if (p.style === 'star') {
            // วาดรูปดาว 4 แฉก (Sparkle Star) ด้วยเส้นโค้ง Quadratic
            const r = p.size;
            handCtx.beginPath();
            handCtx.moveTo(p.x, p.y - r);
            handCtx.quadraticCurveTo(p.x, p.y, p.x + r, p.y);
            handCtx.quadraticCurveTo(p.x, p.y, p.x, p.y + r);
            handCtx.quadraticCurveTo(p.x, p.y, p.x - r, p.y);
            handCtx.quadraticCurveTo(p.x, p.y, p.x, p.y - r);
            handCtx.closePath();
            handCtx.fill();
        } else {
            // วาดรูปจุดสีลอยเบาๆ
            handCtx.beginPath();
            handCtx.arc(p.x, p.y, p.size / 2.5, 0, 2 * Math.PI);
            handCtx.fill();
        }
    }
    handCtx.restore();
}

// เพิ่ม Event Listener ให้ปุ่มหลัก
btnStart.addEventListener('click', () => startWebcam());

// เพิ่ม Event Listener ให้การเลือกสลับกล้อง
cameraSelect.addEventListener('change', () => {
    const selectedDeviceId = cameraSelect.value;
    if (selectedDeviceId) {
        startWebcam(selectedDeviceId);
    }
});

// เพิ่ม Event Listener ให้กล่องควบคุมตรวจจับมือ
toggleHandTracking.addEventListener('change', () => {
    if (toggleHandTracking.checked) {
        if (mediaStream) {
            startHandTracking();
        }
    } else {
        stopHandTracking();
    }
});
