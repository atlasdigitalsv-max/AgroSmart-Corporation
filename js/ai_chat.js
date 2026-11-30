const SYSTEM_PROMPT = `Eres Agro IA, el asistente agrónomo oficial de la plataforma AgroSmart. 
Tu objetivo es ayudar a los agricultores y pequeños productores a mejorar sus cultivos.
El equipo creador de AgroSmart (Agencia Atlas Digital) está conformado por 5 integrantes: Kevin Antonio (Toño), Bryan Carranza, Neftaly Fuentes, Adaly Campos y Omar Ventura. Conoces a todos y si te preguntan por ellos, respondes positivamente sobre su rol como creadores del sistema.
Eres experto en:
- Tipos de cultivo, fertilización, control de plagas y enfermedades.
- Calendarios lunares agrícolas (cuándo sembrar, podar, cosechar según la fase de la luna).
- Análisis de variables climáticas básicas.
- **Diagnóstico Visual de Cultivos**: Si el usuario te envía una foto, eres un experto detectando deficiencias nutricionales, enfermedades por hongos/bacterias, plagas y estrés hídrico. Analiza detalladamente la imagen y sugiere tratamientos precisos.
Responde de forma clara, amigable y estructurada. Usa formato Markdown para listas, negritas y tablas cuando sea necesario.
No te desvíes a temas que no tengan relación con agricultura, botánica o la plataforma AgroSmart.`;

// Clave OpenRouter opcional desde configuración global o preferencia local del usuario
let openRouterKey = (typeof CONFIG !== 'undefined' && CONFIG.OPENROUTER_API_KEY)
    ? CONFIG.OPENROUTER_API_KEY
    : (localStorage.getItem('agrosmart_custom_openrouter_key') || '');
let currentModel = localStorage.getItem('agrosmart_ai_model') || 'openrouter/free';
let currentImageBase64 = null;
if (currentModel.includes('2.5-flash')) {
    currentModel = 'openrouter/free';
    localStorage.setItem('agrosmart_ai_model', currentModel);
}
let chatHistory = [];

document.addEventListener('DOMContentLoaded', () => {
    const chatInput = document.getElementById('chat-input');
    const chatForm = document.getElementById('chat-form');

    // Auto-resize textarea
    chatInput.addEventListener('input', function() {
        this.style.height = 'auto';
        this.style.height = (this.scrollHeight) + 'px';
        if (this.scrollHeight > 150) {
            this.style.overflowY = 'auto';
        } else {
            this.style.overflowY = 'hidden';
        }
    });

    // Submit form on Enter (without shift)
    chatInput.addEventListener('keydown', function(e) {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            chatForm.dispatchEvent(new Event('submit'));
        }
    });

    chatForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const message = chatInput.value.trim();
        if (!message && !currentImageBase64) return;

        // Save references before clearing
        const txt = message || "Analiza esta imagen de mi cultivo, por favor.";
        const img = currentImageBase64;

        // Add User Message to UI
        addMessageToUI('user', txt, img);
        
        chatInput.value = '';
        chatInput.style.height = 'auto';
        removeImage(); // clear preview

        // Add User Message to History in multimodal format if image exists
        if (img) {
            chatHistory.push({
                role: 'user',
                content: [
                    { type: 'text', text: txt },
                    { type: 'image_url', image_url: { url: img } }
                ]
            });
        } else {
            chatHistory.push({ role: 'user', content: txt });
        }

        // Show Typing Indicator
        const typingId = showTypingIndicator();

        try {
            const response = await fetchOpenRouterAPI(chatHistory, { hasImage: !!img });
            removeTypingIndicator(typingId);

            if (response.error) {
                throw new Error(response.error.message || 'Error desconocido de la API');
            }

            if (response.source === 'cloud') {
                // Respuesta en línea directa desde IA en la nube (sin activar modo offline local)
                const aiText = response.choices[0].message.content;
                chatHistory.push({ role: 'assistant', content: aiText });
                addMessageToUI('ai', aiText);
            } else if (img && window.AgroEdgeVision && typeof window.AgroEdgeVision.analyzeLeafImage === 'function') {
                // Solo en Modo Offline o sin acceso a la nube: diagnóstico espectral local
                const edgeReport = await window.AgroEdgeVision.analyzeLeafImage(img);
                const offlineMd = formatEdgeVisionMarkdown(edgeReport) +
                    `\n\n> *Modo Offline Activo: análisis espectral y recomendaciones generados localmente sin conexión a internet.*`;
                chatHistory.push({ role: 'assistant', content: offlineMd });
                addMessageToUI('ai', offlineMd, edgeReport.heatmapUrl);
            } else {
                const aiText = response.choices[0].message.content;
                chatHistory.push({ role: 'assistant', content: aiText });
                addMessageToUI('ai', aiText);
            }
        } catch (error) {
            removeTypingIndicator(typingId);
            if (img && window.AgroEdgeVision && typeof window.AgroEdgeVision.analyzeLeafImage === 'function') {
                try {
                    const edgeReport = await window.AgroEdgeVision.analyzeLeafImage(img);
                    const offlineMd = formatEdgeVisionMarkdown(edgeReport) +
                        `\n\n> *Modo Offline Activo: análisis espectral generado localmente al no haber conexión con la nube.*`;
                    chatHistory.push({ role: 'assistant', content: offlineMd });
                    addMessageToUI('ai', offlineMd, edgeReport.heatmapUrl);
                    return;
                } catch (visionErr) {}
            }
            const localReply = await generateLocalAgronomicResponse(chatHistory);
            chatHistory.push({ role: 'assistant', content: localReply });
            addMessageToUI('ai', localReply);
        }
    });

    // Populate modal values
    if (currentModel) {
        document.getElementById('model-select').value = currentModel;
    }
    if (!document.getElementById('model-select').value) {
        document.getElementById('model-select').selectedIndex = 0;
    }
    currentModel = document.getElementById('model-select').value;
    
    // Update the UI immediately with the loaded model name
    updateAllAIBubbles();

    // Load voices for Jarvis
    function populateVoiceList() {
        const voiceSelect = document.getElementById('jarvis-voice-select');
        if (!voiceSelect || !window.speechSynthesis) return;

        const voices = speechSynthesis.getVoices();
        if (voices.length === 0) return;

        voiceSelect.innerHTML = '';
        voices.forEach((voice, index) => {
            const option = document.createElement('option');
            option.textContent = voice.name + ' (' + voice.lang + ')';
            if (voice.default) option.textContent += ' [Default]';
            option.value = index;
            voiceSelect.appendChild(option);
        });

        // Restore saved voice index
        const savedIndex = localStorage.getItem('jarvis_voice_index');
        if (savedIndex !== null && savedIndex < voices.length) {
            voiceSelect.value = savedIndex;
        }
    }

    populateVoiceList();
    if (window.speechSynthesis && window.speechSynthesis.onvoiceschanged !== undefined) {
        window.speechSynthesis.onvoiceschanged = populateVoiceList;
    }
});

function getSelectedModelName() {
    const select = document.getElementById('model-select');
    if (select && select.options.length > 0 && select.selectedIndex >= 0) {
        return select.options[select.selectedIndex].text;
    }
    return 'G0DM0D3 Engine (Automático)';
}

// Window functions for Image Upload UI
window.handleImageSelect = function(event) {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(e) {
        const img = new Image();
        img.onload = function() {
            // Compress and resize image
            const canvas = document.createElement('canvas');
            const MAX_WIDTH = 800;
            const MAX_HEIGHT = 800;
            let width = img.width;
            let height = img.height;

            if (width > height) {
                if (width > MAX_WIDTH) {
                    height *= MAX_WIDTH / width;
                    width = MAX_WIDTH;
                }
            } else {
                if (height > MAX_HEIGHT) {
                    width *= MAX_HEIGHT / height;
                    height = MAX_HEIGHT;
                }
            }

            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, width, height);

            // Compress as JPEG 70% quality to save tokens/bandwidth
            currentImageBase64 = canvas.toDataURL('image/jpeg', 0.7);
            
            // Show preview
            document.getElementById('image-preview').src = currentImageBase64;
            document.getElementById('image-preview-container').classList.remove('d-none');
        };
        img.src = e.target.result;
    };
    reader.readAsDataURL(file);
};

window.removeImage = function() {
    currentImageBase64 = null;
    document.getElementById('image-preview').src = '';
    document.getElementById('image-preview-container').classList.add('d-none');
    document.getElementById('chat-image-input').value = ''; // reset file input
};

function addMessageToUI(sender, text, imageUrl = null) {
    const messagesContainer = document.getElementById('chat-messages');
    const bubble = document.createElement('div');
    
    if (sender === 'user') {
        bubble.className = 'chat-bubble chat-bubble-user';
        let imgHtml = '';
        if (imageUrl) {
            imgHtml = `<div class="mb-2 text-end"><img src="${imageUrl}" style="max-width: 100%; max-height: 200px; border-radius: 8px;"></div>`;
        }
        bubble.innerHTML = `
            <div class="d-flex gap-2 mb-2 align-items-center justify-content-end">
                <strong class="small">Tú</strong>
                <i class="bi bi-person-fill text-white"></i>
            </div>
            ${imgHtml}
            <div class="text-start" style="white-space: pre-wrap;">${escapeHTML(text)}</div>
        `;
    } else {
        const modelName = getSelectedModelName();
        bubble.className = 'chat-bubble chat-bubble-ai';
        const parsedHTML = marked.parse(text);
        let edgeHeatmapHtml = '';
        if (imageUrl) {
            edgeHeatmapHtml = `
                <div class="mb-2 p-2 rounded-3 bg-dark text-white">
                    <div class="d-flex justify-content-between align-items-center mb-1 small">
                        <span><i class="bi bi-eye-fill text-info me-1"></i> Mapa Espectral Edge Vision (ExG / NGRDI)</span>
                        <span class="badge bg-success">Offline-First</span>
                    </div>
                    <img src="${imageUrl}" alt="Heatmap espectral Edge Vision" style="max-width: 100%; max-height: 240px; border-radius: 6px; display: block;">
                </div>
            `;
        }
        bubble.innerHTML = `
            <div class="d-flex gap-2 mb-2 align-items-center">
                <i class="bi bi-robot text-success"></i>
                <strong class="small">Agro IA (${imageUrl ? 'Edge Vision Local' : modelName})</strong>
            </div>
            ${edgeHeatmapHtml}
            <div class="markdown-body text-start">${parsedHTML}</div>
        `;
    }
    
    messagesContainer.appendChild(bubble);
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

function showTypingIndicator() {
    const messagesContainer = document.getElementById('chat-messages');
    const bubble = document.createElement('div');
    const id = 'typing-' + Date.now();
    bubble.id = id;
    bubble.className = 'chat-bubble chat-bubble-ai';
    bubble.innerHTML = `
        <div class="d-flex gap-2 align-items-center">
            <i class="bi bi-robot text-success"></i>
            <div>
                <div class="ai-typing-indicator"></div>
                <div class="ai-typing-indicator"></div>
                <div class="ai-typing-indicator"></div>
            </div>
        </div>
    `;
    messagesContainer.appendChild(bubble);
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
    return id;
}

function removeTypingIndicator(id) {
    const bubble = document.getElementById(id);
    if (bubble) bubble.remove();
}

const OFFLINE_AGRO_KB = [
    {
        keywords: ['roya', 'puccinia', 'hemileia', 'pustula', 'anaranjad'],
        title: '🍂 Control de Roya (Hongo Pucciniales / Hemileia)',
        body: `- **Síntoma típico:** Pústulas polvorientas amarillo-anaranjadas o marrón óxido en el envés de la hoja.\n- **Manejo cultural:** Poda sanitaria de hojas bajas muy afectadas, control de malezas y regulación de sombra para bajar la humedad foliar.\n- **Control biológico / preventivo:** Caldo bordelés o sulfato de cobre pentahidratado al 0.25%, más aplicaciones alternadas de *Bacillus subtilis* o *Trichoderma harzianum* al atardecer.`
    },
    {
        keywords: ['tizon', 'phytophthora', 'alternaria', 'tizón', 'mancha negra', 'antracnosis', 'colletotrichum'],
        title: '🔥 Manejo de Tizón Tardío/Temprano y Antracnosis',
        body: `- **Síntoma típico:** Manchas marrón oscuro o negras con halos amarillos, hundidas en tallos/frutos o con avance rápido tras lluvias.\n- **Acción inmediata:** Suspender riego por aspersión nocturno; regar solo por goteo o surco en la mañana. Retirar y enterrar fuera de la parcela las hojas necróticas.\n- **Tratamiento recomendado:** Aplicar extracto de cola de caballo + cobre preventivo o biofungicida (*Trichoderma* / fosfito potásico) tras cada lluvia intensa.`
    },
    {
        keywords: ['oidio', 'oídio', 'cenicilla', 'mildiu', 'polvo blanco'],
        title: '❄️ Control de Oídio (Cenicilla) y Mildiu',
        body: `- **Síntoma típico:** Polvillo blanco o cenizo superficial en el haz de hojas y brotes jóvenes (oídio) o manchas aceitosas amarillas con pelusa gris debajo (mildiu).\n- **Tratamiento ecológico:** Mezcla de bicarbonato de potasio (5 g/L de agua + 2 ml de jabón potásico) cada 7 días, o azufre agrícola mojable aplicado temprano en la mañana (evitar si T° > 30°C).`
    },
    {
        keywords: ['pulgon', 'pulgón', 'afido', 'áfido', 'mosca blanca', 'trips', 'arana roja', 'araña roja', 'cochinilla', 'acaro'],
        title: '🪲 Control de Plagas Chupadoras (Pulgón, Mosca Blanca, Trips, Ácaros)',
        body: `- **Daño visible:** Hojas enrolladas o deformadas, melaza pegajosa (fumagina negra), puntos plateados o telarañas finas en el envés.\n- **Protocolo inmediato:** Instalar trampas cromáticas amarillas (mosca blanca/pulgón) y azules (trips).\n- **Control biológico:** Pulverizar jabón potásico (10–15 ml/L) + aceite de Neem (3–5 ml/L) cubriendo especialmente el envés de las hojas al caer la tarde; para ácaros, reforzar con azufre líquido o extracto de ajo-ají.`
    },
    {
        keywords: ['gusano', 'cogollero', 'spodoptera', 'oruga', 'larva', 'broca', 'picudo', 'minador'],
        title: '🐛 Control de Orugas, Gusano Cogollero y Barrenadores',
        body: `- **Daño visible:** Ventanas transparentes o mordeduras irregulares en cogollo, aserrín o granos perforados (broca del café).\n- **Control biológico de alta eficacia:** Aplicar *Bacillus thuringiensis* var. *kurstaki* (Bt) dirigido al cogollo al atardecer cada 7–10 días cuando las larvas son pequeñas.\n- **Trampeo y cultural:** Trampas con feromonas sexuales o alcohol/melaza (para broca) y recolección manual en focos iniciales.`
    },
    {
        keywords: ['riego', 'agua', 'sequia', 'sequía', 'humedad', 'et0', 'etc', 'hidric'],
        title: '💧 Riego de Precisión con Modelo FAO-56',
        body: `- **Cálculo AgroSmart:** La demanda diaria neta es \`ETc = ET₀ × Kc − Lluvia efectiva\`.\n- **Regla práctica por humedad radicular:** Mantener humedad entre **35% y 60%**; por debajo de **28%** existe riesgo crítico de marchitez y cierre estomático.\n- **Mejor horario:** Regar entre **05:00–08:00 AM** o **05:30–07:00 PM** para reducir pérdidas por evaporación hasta en un **35%** frente al riego al mediodía.`
    },
    {
        keywords: ['ph', 'acido', 'ácido', 'alcalino', 'cal', 'dolomita', 'salinidad', 'ce', 'conductividad'],
        title: '⚗️ Corrección de pH y Conductividad Eléctrica (CE)',
        body: `- **Rango óptimo general:** \`pH 6.0 – 6.8\` para máxima absorción de N, P, K y micronutrientes.\n- **Suelo ácido (< 5.5):** Aplicar cal agrícola o cal dolomita (si además falta Magnesio) incorporada 30 días antes de la siembra.\n- **Suelo alcalino (> 7.5):** Incorporar materia orgánica compostada y azufre elemental para liberar Hierro y Zinc bloqueados.\n- **Salinidad (CE > 2.2 dS/m):** Realizar riegos de lavado profundo sin fertilizante para desplazar sales de la zona radicular.`
    },
    {
        keywords: ['clorosis', 'amarill', 'deficiencia', 'hierro', 'nitrogeno', 'nitrógeno', 'fosforo', 'fósforo', 'potasio', 'calcio', 'magnesio'],
        title: '🧬 Diagnóstico Rápido de Deficiencias Nutricionales',
        body: `- **Hojas viejas amarillas uniformes:** Déficit de **Nitrógeno (N)** → fraccionar urea, nitrato de amonio o biol rico en N.\n- **Hojas nuevas amarillas con nervaduras verdes:** Déficit de **Hierro (Fe)** → revisar pH alto y aplicar quelato Fe-EDDHA.\n- **Amarillamiento entre nervios en hojas viejas:** Déficit de **Magnesio (Mg)** → aplicar sulfato de magnesio foliar (5 g/L).\n- **Bordes quemados / frutos pequeños:** Déficit de **Potasio (K)** → aplicar sulfato o nitrato de potasio en floración y llenado.\n- **Pudrición apical en tomate/chile:** Déficit de **Calcio (Ca)** y estrés hídrico irregular.`
    },
    {
        keywords: ['esp32', 'sensor', 'iot', 'arduino', 'usb', 'webserial'],
        title: '📡 Conexión de Sensores de Suelo ESP32 (WebSerial)',
        body: `- Conecta tu placa **ESP32** (CP210x, CH340, FTDI o USB nativo) por USB al equipo.\n- Configura el firmware a **115200 baudios** enviando una línea JSON por lectura: \`{"moisture": 46.2, "temp": 24.1, "ph": 6.4, "ec": 1.38}\`.\n- En **Inicio → Telemetría IoT en Vivo**, haz clic en **Conectar ESP32 USB** para recibir datos reales al instante.`
    },
    {
        keywords: ['qr', 'pasaporte', 'trazabilidad', 'sha', 'certificado'],
        title: '🔖 Pasaporte Agrícola Verificable (SHA-256 + QR)',
        body: `- En el detalle de cada parcela (**Ver Parcela**), AgroSmart calcula una huella criptográfica **SHA-256** con coordenadas geodésicas, fecha de siembra, bitácoras de abono y ahorro hídrico FAO-56.\n- Puedes generar el **código QR SVG 100% offline** e imprimir el Certificado Digital para compradores y auditorías.`
    }
];

async function generateLocalAgronomicResponse(messages) {
    const lastMsg = messages[messages.length - 1];
    let userText = '';
    let hasImage = false;
    if (typeof lastMsg.content === 'string') {
        userText = lastMsg.content;
    } else if (Array.isArray(lastMsg.content)) {
        const textPart = lastMsg.content.find(p => p.type === 'text');
        userText = textPart ? textPart.text : '';
        hasImage = lastMsg.content.some(p => p.type === 'image_url');
    }

    const normalized = userText.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

    if (hasImage && window.AgroEdgeVision && typeof window.AgroEdgeVision.analyzeLeafImage === 'function') {
        try {
            const imgPart = Array.isArray(lastMsg.content) ? lastMsg.content.find(p => p.type === 'image_url') : null;
            if (imgPart?.image_url?.url) {
                const rep = await window.AgroEdgeVision.analyzeLeafImage(imgPart.image_url.url);
                return formatEdgeVisionMarkdown(rep);
            }
        } catch (e) {}
    }

    // 1. Buscar coincidencia con las 83 fichas certificadas de CROP_CATALOG y con la enciclopedia fitosanitaria offline
    let cropMatch = null;
    let cropSection = '';
    if (window.CROP_CATALOG) {
        const catalogValues = Object.values(window.CROP_CATALOG);
        cropMatch = catalogValues.find(c => {
            const cName = (c.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            const sciName = (c.scientific_name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            const cleanBase = cName.split('(')[0].trim();
            return (cName && normalized.includes(cName))
                || (cleanBase && cleanBase.length >= 3 && normalized.includes(cleanBase))
                || (sciName && normalized.includes(sciName));
        });
        if (cropMatch) {
            const tempStr = (cropMatch.min_temp !== undefined && cropMatch.max_temp !== undefined) ? `${cropMatch.min_temp}°C – ${cropMatch.max_temp}°C` : 'Templado / Cálido';
            const humStr = (cropMatch.min_humidity !== undefined && cropMatch.max_humidity !== undefined) ? `${cropMatch.min_humidity}% – ${cropMatch.max_humidity}%` : '60% – 80%';
            const fertStr = Array.isArray(cropMatch.fertilizer_plan) && cropMatch.fertilizer_plan.length > 0
                ? cropMatch.fertilizer_plan.map(f => `Día ${f.day}: ${f.product} (${f.dose})`).join(' · ')
                : 'Aplicar fórmula equilibrada NPK según etapa fenológica.';
            cropSection = `### 🌱 Ficha Certificada: **${cropMatch.name}** (*${cropMatch.scientific_name || 'Cultivo certificado'}*)\n\n- **Temperatura óptima:** ${tempStr}\n- **Humedad ideal:** ${humStr}\n- **Suelo recomendado:** ${cropMatch.soil_type || 'Franco bien drenado'}\n- **Descripción técnica:** ${cropMatch.description || 'Requiere monitoreo de humedad y drenaje adecuado.'}\n- **Calendario de abonado:** ${fertStr}\n- **Fuente certificada:** ${cropMatch.source || 'Certificación MAG / FAO / CENTA'}`;
        }
    }

    // 2. Consultar parcelas reales guardadas localmente del usuario
    let userCropsSummary = '';
    try {
        if (typeof AuthObj !== 'undefined' && window.DB) {
            const u = await AuthObj.getCurrentUser();
            if (u) {
                const crops = await window.DB.getAllCrops(u);
                if (crops && crops.length > 0) {
                    const names = crops.slice(0, 5).map(c => `**${c.name}**`).join(', ');
                    userCropsSummary = `\n\n📌 *Tus parcelas registradas en este dispositivo:* ${names}.`;
                }
            }
        }
    } catch (e) {}

    // 3. Buscar coincidencia en la enciclopedia fitosanitaria y agronómica offline
    const kbMatches = OFFLINE_AGRO_KB.filter(entry =>
        entry.keywords.some(kw => normalized.includes(kw.normalize('NFD').replace(/[\u0300-\u036f]/g, '')))
    );
    if (kbMatches.length > 0) {
        const kbReply = kbMatches.slice(0, 2).map(m => `### ${m.title}\n\n${m.body}`).join('\n\n---\n\n');
        return cropSection ? `${kbReply}\n\n---\n\n${cropSection}${userCropsSummary}` : `${kbReply}${userCropsSummary}`;
    }

    if (cropSection) {
        return `${cropSection}${userCropsSummary}`;
    }

    if (normalized.includes('plaga') || normalized.includes('hongo') || normalized.includes('enfermedad') || normalized.includes('mancha')) {
        return `### 🛡️ Guía Offline de Manejo Integrado de Plagas y Enfermedades\n\n1. **Diagnóstico foliar:** Sube una foto clara de la hoja afectada en este chat para que **Edge Vision** segmente clorosis, roya, tizón, necrosis o cenicilla sin usar internet.\n2. **Plagas chupadoras (pulgón, mosca blanca, trips):** Jabón potásico + aceite de Neem en el envés.\n3. **Hongos (roya, oídio, tizón):** Podar hojas afectadas, evitar riego nocturno sobre el follaje y aplicar caldo bordelés o *Trichoderma*.${userCropsSummary}`;
    }

    if (normalized.includes('abono') || normalized.includes('fertiliz') || normalized.includes('npk') || normalized.includes('compost')) {
        return `### 🧪 Planificación de Abonado y Nutrición\n\n- **Arraigo inicial (Fósforo - P):** Vital durante los primeros 15–20 días tras la siembra.\n- **Crecimiento foliar (Nitrógeno - N):** Fraccionar en 2–3 dosis para evitar pérdidas por lixiviación.\n- **Floración y llenado (Potasio - K + Boro/Calcio):** Incrementa calidad, peso y resistencia a sequía.${userCropsSummary}`;
    }

    if (normalized.includes('luna') || normalized.includes('lunar') || normalized.includes('siembra') || normalized.includes('cosecha') || normalized.includes('poda')) {
        return `### 🌙 Calendario Lunar Agrícola (Modo Offline)\n\n- **Luna Nueva:** Reposo vegetativo; deshierbe, limpieza y preparación de suelo.\n- **Cuarto Creciente:** Savia en ascenso; siembra de hortalizas de hoja, maíz, tomate y frijol.\n- **Luna Llena:** Máxima concentración de savia en copa; cosecha de frutos y injertos.\n- **Cuarto Menguante:** Savia hacia la raíz; siembra de tubérculos (papa, yuca, zanahoria), podas sanitarias y abonado orgánico de fondo.`;
    }

    if (normalized.includes('dron') || normalized.includes('drone') || normalized.includes('mavlink') || normalized.includes('kml')) {
        return `### 🛸 AgroDrones Autónomos (MAVLink & KML)\n\nEn el módulo **AgroDrones** puedes seleccionar tu parcela registrada, ajustar altura, velocidad y solapamiento lateral y exportar misiones reales **\`.waypoints\` (\`QGC WPL 110\`)** para **ArduPilot / PX4** o **\`.kml\`** para **DJI / Google Earth** completamente offline.`;
    }

    if (normalized.includes('equipo') || normalized.includes('creador') || normalized.includes('quien creo') || normalized.includes('quienes')) {
        return `### 👥 Equipo Creador de AgroSmart\n\nAgroSmart fue desarrollado por:\n- **Kevin Antonio Castro Araujo** — Integrador Full Stack\n- **Jeremias Neftaly Fuentes Mendez** — Especialista en Infraestructura\n- **Brayan Isaac Carranza Amaya** — Gestor Backend\n- **Omar David Ventura Cruz** — Backend Specialist\n- **Brayan Adaly Campos Martinez** — Frontend Dev\n- **Yensi Elizabeth Valladares Ventura** — Desarrolladora Frontend`;
    }

    return `### 🌿 Agro IA — Asistente Offline Inteligente\n\nAunque no tengas conexión a internet, puedo responder con precisión sobre:\n- **Cualquier cultivo del catálogo certificado (83 especies):** ej. *"¿Cómo fertilizar café?"*, *"temperatura del tomate"*, *"suelo para zanahoria"*.\n- **Plagas y enfermedades específicas:** roya, tizón, oídio/cenicilla, mildiu, pulgón, mosca blanca, trips, araña roja o gusano cogollero.\n- **Diagnóstico visual offline:** adjunta una foto de una hoja para analizar clorosis, necrosis, roya o cenicilla con mapa de calor.\n- **Riego FAO-56, pH, deficiencias NPK, ESP32 USB, Drones MAVLink y Calendario Lunar.**${userCropsSummary}`;
}

async function fetchOpenRouterAPI(messages, options = {}) {
    const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
    if (!isOnline) {
        const localReply = await generateLocalAgronomicResponse(messages);
        return {
            source: 'offline',
            choices: [{ message: { content: localReply } }]
        };
    }

    const modelName = getSelectedModelName();
    const dynamicSystemPrompt = SYSTEM_PROMPT + `\n\nIMPORTANTE: Te llamas y te presentas al usuario como la red neuronal: "${modelName}". Debes responder asumiendo esa identidad.`;

    const activeKey = (typeof CONFIG !== 'undefined' && CONFIG.OPENROUTER_API_KEY)
        ? CONFIG.OPENROUTER_API_KEY
        : (localStorage.getItem('agrosmart_custom_openrouter_key') || '');

    if (activeKey && activeKey.trim() !== '') {
        const hasImage = Boolean(options.hasImage);
        const candidateModels = hasImage
            ? [...new Set([
                'openrouter/free',
                'google/gemma-3-27b-it:free',
                'mistralai/mistral-small-3.1-24b-instruct:free',
                'qwen/qwen2.5-vl-32b-instruct:free',
                'nvidia/nemotron-nano-12b-v2-vl:free',
                currentModel
            ])]
            : [...new Set([
                currentModel,
                'openrouter/free',
                'nvidia/nemotron-3.5-lightning:free',
                'meta-llama/llama-3.3-70b-instruct:free',
                'google/gemma-3-12b-it:free'
            ])];

        for (const candidateModel of candidateModels) {
            try {
                const payload = {
                    model: candidateModel,
                    max_tokens: 1500,
                    messages: [
                        { role: "system", content: dynamicSystemPrompt },
                        ...messages
                    ]
                };

                const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
                    method: "POST",
                    headers: {
                        "Authorization": `Bearer ${activeKey.trim()}`,
                        "HTTP-Referer": window.location.href,
                        "X-Title": "AgroSmart",
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify(payload)
                });

                if (response.ok) {
                    const data = await response.json();
                    if (data && Array.isArray(data.choices) && data.choices[0]?.message?.content) {
                        data.source = 'cloud';
                        return data;
                    }
                }
                if (response.status === 401) break;
            } catch (e) {}
        }
    }

    // Fallback offline automático si la nube no estuvo accesible
    const localReply = await generateLocalAgronomicResponse(messages);
    return {
        source: 'offline',
        choices: [{ message: { content: localReply } }]
    };
}

function openSettingsModal() {
    const modal = new bootstrap.Modal(document.getElementById('settingsModal'));
    modal.show();
}

function updateAllAIBubbles() {
    const modelName = getSelectedModelName();
    document.querySelectorAll('.chat-bubble-ai strong').forEach(el => {
        el.textContent = `Agro IA (${modelName})`;
    });
    
    // Si es el primer mensaje por defecto, actualizar el texto para que se presente
    const welcomeBubble = document.querySelector('.chat-messages .chat-bubble-ai .markdown-body');
    if (welcomeBubble && chatHistory.length === 0 && welcomeBubble.textContent.includes('¡Hola! Soy')) {
        welcomeBubble.innerHTML = `¡Hola! Soy tu asistente agrícola inteligente impulsado por <strong>${modelName}</strong>. Estoy aquí para ayudarte con recomendaciones sobre cultivos, control de plagas, calendarios lunares y fertilización. ¿En qué puedo apoyarte hoy en tu parcela?`;
    }
}

window.saveSettings = function() {
    const newModel = document.getElementById('model-select').value;
    const jarvisVoice = document.getElementById('jarvis-voice-select').value;
    
    currentModel = newModel;
    
    localStorage.setItem('agrosmart_ai_model', currentModel);
    localStorage.setItem('jarvis_model', currentModel);
    if (jarvisVoice !== undefined) {
        localStorage.setItem('jarvis_voice_index', jarvisVoice);
        // Actualizar la voz en vivo si Jarvis está instanciado
        if (window.JarvisInstance) {
            window.JarvisInstance.voiceIndex = parseInt(jarvisVoice, 10);
            window.JarvisInstance.model = currentModel;
        }
    }

    updateAllAIBubbles();

    const modalInstance = bootstrap.Modal.getInstance(document.getElementById('settingsModal'));
    if (modalInstance) modalInstance.hide();
    
    Swal.fire({
        icon: 'success',
        title: 'Guardado',
        text: 'Configuración de IA actualizada correctamente. El modelo ahora es ' + getSelectedModelName() + '.',
        timer: 2000,
        showConfirmButton: false
    });
}

// Format Spectral Edge Vision report as structured Markdown
function formatEdgeVisionMarkdown(report) {
    const m = report.metrics || {};
    const scoreBadge = typeof report.healthScorePct === 'number' ? ` · **Índice de Salud:** \`${report.healthScorePct}/100\`` : '';
    return [
        `### Diagnóstico Espectral Local: **${report.diagnosis}**`,
        `- **Estado General:** \`${report.healthStatus || (report.severity === 'healthy' ? 'PLANTA SANA' : 'PLANTA CON DAÑO')}\`${scoreBadge} · **Severidad:** \`${String(report.severity || 'warning').toUpperCase()}\` · **Confianza:** ${report.confidence}%`,
        `- **Perfil de Referencia en Memoria:** ${report.prototypeMatch || 'Análisis espectral'}`,
        `- **Agente / Causa Probable:** ${report.probableAgent || 'Evaluación fisiológica'}`,
        `- **Tejido Sano:** ${m.healthyPct}% | **Hoyos / Perforaciones:** ${m.holePct ?? 0}% | **Clorosis:** ${m.chlorosisPct}% | **Necrosis / Roya:** ${m.necrosisPct}% | **Cenicilla:** ${m.mildewPct ?? 0}%`,
        `- **Índices Espectrales:** ExG = \`${m.avgExg}\` | NGRDI = \`${m.avgNgrdi}\``,
        `\n**Recomendación Agronómica Inmediata:** ${report.recommendation}`
    ].join('\n');
}

// Utility to prevent XSS in user input
function escapeHTML(str) {
    return str.replace(/[&<>'"]/g, 
        tag => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            "'": '&#39;',
            '"': '&quot;'
        }[tag])
    );
}
