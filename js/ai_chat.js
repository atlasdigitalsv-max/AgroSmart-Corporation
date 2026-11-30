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

        // Pillar 3: Local Edge Vision Spectral Analysis (works 100% offline & zero cost)
        let edgeReport = null;
        if (img && window.AgroEdgeVision && typeof window.AgroEdgeVision.analyzeLeafImage === 'function') {
            try {
                edgeReport = await window.AgroEdgeVision.analyzeLeafImage(img);
            } catch (visionErr) {}
        }

        try {
            const response = await fetchOpenRouterAPI(chatHistory);
            removeTypingIndicator(typingId);
            
            if (response.error) {
                throw new Error(response.error.message || 'Error desconocido de la API');
            }

            if (edgeReport) {
                const edgeMd = formatEdgeVisionMarkdown(edgeReport);
                addMessageToUI('ai', edgeMd, edgeReport.heatmapUrl);
            }

            const aiText = response.choices[0].message.content;
            chatHistory.push({ role: 'assistant', content: aiText });
            addMessageToUI('ai', aiText);

        } catch (error) {
            removeTypingIndicator(typingId);
            if (edgeReport) {
                const offlineMd = formatEdgeVisionMarkdown(edgeReport) + `\n\n> *Modo Offline Activo: diagnóstico espectral generado 100% localmente en tu dispositivo sin conexión a la nube.*`;
                chatHistory.push({ role: 'assistant', content: offlineMd });
                addMessageToUI('ai', offlineMd, edgeReport.heatmapUrl);
                return;
            }
            Swal.fire({
                icon: 'error',
                title: 'Error de Conexión',
                text: error.message || 'No se pudo contactar con la IA. Verifica tu API Key o conexión.',
                confirmButtonColor: '#10b981'
            });
            // Remove the failed message from history
            chatHistory.pop();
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

    const customKeyInput = document.getElementById('custom-openrouter-key');
    if (customKeyInput) {
        customKeyInput.value = localStorage.getItem('agrosmart_custom_openrouter_key') || '';
    }
    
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

    if (hasImage) {
        return `### 🔍 Diagnóstico Visual Preliminar (Modo Local)\n\nHe recibido la fotografía de tu cultivo. Para completar una evaluación de precisión:\n- **Revisa el envés de las hojas** buscando manchas cloróticas, esporas blancas/anaranjadas (roya u oídio) o insectos chupadores.\n- **Estrés hídrico vs. nutricional:** Si el amarillamiento empieza en hojas viejas (inferiores), suele indicar deficiencia de **Nitrógeno (N)**; si ocurre en brotes nuevos, revisa **Hierro (Fe) o Magnesio (Mg)**.\n- **Acción recomendada:** Registra la incidencia en la ficha de tu parcela en **AgroSmart** y programa una inspección preventiva.`;
    }

    // Buscar coincidencia en el catálogo agronómico real
    if (window.CROP_CATALOG) {
        const catalogValues = Object.values(window.CROP_CATALOG);
        const match = catalogValues.find(c => {
            const cName = (c.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            const cleanBase = cName.split('(')[0].trim();
            return (cName && normalized.includes(cName)) || (cleanBase && cleanBase.length >= 3 && normalized.includes(cleanBase));
        });
        if (match) {
            const tempStr = (match.min_temp !== undefined && match.max_temp !== undefined) ? `${match.min_temp}°C – ${match.max_temp}°C` : 'Templado / Cálido';
            const humStr = (match.min_humidity !== undefined && match.max_humidity !== undefined) ? `${match.min_humidity}% – ${match.max_humidity}%` : '60% – 80%';
            const fertStr = Array.isArray(match.fertilizer_plan) && match.fertilizer_plan.length > 0
                ? match.fertilizer_plan.map(f => `Día ${f.day}: ${f.product} (${f.dose})`).join(' · ')
                : 'Aplicar fórmula equilibrada NPK según etapa fenológica.';
            return `### 🌱 Guía Técnica para **${match.name}** (*${match.scientific_name || 'Cultivo certificado'}*)\n\n- **Temperatura óptima:** ${tempStr}\n- **Humedad ideal:** ${humStr}\n- **Suelo recomendado:** ${match.soil_type || 'Franco bien drenado'}\n- **Notas técnicas:** ${match.description || 'Requiere monitoreo de humedad y drenaje adecuado.'}\n- **Plan de fertilización:** ${fertStr}\n\n💡 *Consejo AgroSmart:* Registra este cultivo en **Registrar Parcela** para activar recordatorios automáticos de abonado.`;
        }
    }

    // Consultar cultivos del usuario actual si está disponible
    let userCropsSummary = '';
    try {
        if (typeof AuthObj !== 'undefined' && window.DB) {
            const u = await AuthObj.getCurrentUser();
            if (u) {
                const crops = await window.DB.getAllCrops(u);
                if (crops && crops.length > 0) {
                    const names = crops.slice(0, 5).map(c => `**${c.name}**`).join(', ');
                    userCropsSummary = `\n\n📌 *Tus parcelas activas detectadas:* ${names}.`;
                }
            }
        }
    } catch (e) {}

    if (normalized.includes('plaga') || normalized.includes('hongo') || normalized.includes('enfermedad') || normalized.includes('gusano')) {
        return `### 🛡️ Manejo Integrado de Plagas y Enfermedades\n\n1. **Monitoreo temprano:** Inspecciona 10 plantas al azar por sector cada 3 días.\n2. **Control biológico preventivo:** Aplica extracto de **Neem** o *Bacillus thuringiensis* al atardecer para evitar fototoxicidad.\n3. **Prevención de hongos:** Evita el riego por aspersión nocturno y mejora la aireación entre surcos.${userCropsSummary}`;
    }

    if (normalized.includes('abono') || normalized.includes('fertiliz') || normalized.includes('nutri') || normalized.includes('npk')) {
        return `### 🧪 Planificación de Abonado y Nutrición\n\n- **Arraigo inicial (Fósforo - P):** Vital durante los primeros 15–20 días tras la siembra.\n- **Crecimiento foliar (Nitrógeno - N):** Fracciona en 2 aplicaciones para minimizar pérdida por lixiviación.\n- **Floración y llenado (Potasio - K + Boro):** Mejora calibre, dulzura y resistencia al estrés hídrico.\n\nRevisa el apartado **Abonos** dentro de tu parcela para llevar el control exacto.${userCropsSummary}`;
    }

    if (normalized.includes('luna') || normalized.includes('lunar') || normalized.includes('siembra')) {
        return `### 🌙 Influencia Lunar en tus Cultivos\n\n- **Cuarto Creciente:** Ideal para sembrar hortalizas de hoja y cultivos de crecimiento aéreo (maíz, tomate, frijol).\n- **Luna Llena:** Mayor concentración de savia en copa; recomendada para cosechar frutos y trasplantes.\n- **Cuarto Menguante:** La savia desciende hacia la raíz; momento óptimo para raíces, tubérculos, podas y abonado de fondo.\n\nVisita el **Calendario Lunar** en el menú lateral para ver el mapa astral de tu ubicación.`;
    }

    if (normalized.includes('dron') || normalized.includes('drone')) {
        return `### 🛸 AgroDrones Autónomos (Plan Esmeralda)\n\nEl nuevo módulo **AgroDrones** está disponible en vista previa (**Próximamente**) para usuarios con **Plan Esmeralda**.\nIncluirá integración programable para **DJI Agras T50/T40**, **DJI Mavic 3 Multispectral**, **XAG P100 Pro** y drones **ArduPilot/PX4 (MAVLink)**.`;
    }

    return `### 🌿 Asistente Agronómico Agro IA\n\nPuedo ayudarte con recomendaciones técnicas sobre:\n- **Cultivos específicos** (ej. *"¿Cómo cuidar mi cultivo de maíz o café?"*)\n- **Planes de abonado y NPK**\n- **Control de plagas y hongos**\n- **Calendario lunar agrícola** y **riego**\n\n*(Nota: estás utilizando el motor agronómico local de respuesta instantánea. Si deseas conectar un LLM externo adicional, puedes ingresar tu clave API opcional en ⚙️ Configuración.)*${userCropsSummary}`;
}

async function fetchOpenRouterAPI(messages) {
    const modelName = getSelectedModelName();
    const dynamicSystemPrompt = SYSTEM_PROMPT + `\n\nIMPORTANTE: Te llamas y te presentas al usuario como la red neuronal: "${modelName}". Debes responder asumiendo esa identidad.`;

    const activeKey = (typeof CONFIG !== 'undefined' && CONFIG.OPENROUTER_API_KEY)
        ? CONFIG.OPENROUTER_API_KEY
        : (localStorage.getItem('agrosmart_custom_openrouter_key') || '');

    if (activeKey && activeKey.trim() !== '') {
        const candidateModels = [...new Set([
            currentModel,
            'openrouter/free',
            'nvidia/nemotron-3.5-lightning:free',
            'openai/gpt-4o-mini'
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
                    return await response.json();
                }
                // Si la clave no es válida (401), no seguir reintentando otros modelos
                if (response.status === 401) break;
            } catch (e) {}
        }
    }

    // Fallback local inteligente sin errores HTTP 401/402 en consola
    const localReply = await generateLocalAgronomicResponse(messages);
    return {
        choices: [{ message: { content: localReply } }]
    };
}

window.testOpenRouterKey = async function() {
    const inputEl = document.getElementById('custom-openrouter-key');
    const statusEl = document.getElementById('openrouter-test-status');
    const key = (inputEl?.value || '').trim() || ((typeof CONFIG !== 'undefined' && CONFIG.OPENROUTER_API_KEY) ? CONFIG.OPENROUTER_API_KEY.trim() : '');

    if (!key) {
        if (statusEl) statusEl.innerHTML = '<span class="text-warning fw-semibold">Ingresa una API Key sk-or-v1-... para probarla.</span>';
        return;
    }

    if (statusEl) statusEl.innerHTML = '<span class="text-info">Verificando clave con OpenRouter...</span>';
    try {
        const res = await fetch('https://openrouter.ai/api/v1/key', {
            headers: { 'Authorization': `Bearer ${key}` }
        });
        if (res.ok) {
            const info = await res.json();
            const label = info?.data?.label || 'Activa';
            localStorage.setItem('agrosmart_custom_openrouter_key', key);
            openRouterKey = key;
            if (statusEl) statusEl.innerHTML = `<span class="text-success fw-bold"><i class="bi bi-check-circle-fill me-1"></i>Clave válida (${label}). Lista para Agro IA y Jarvis.</span>`;
        } else {
            if (statusEl) statusEl.innerHTML = '<span class="text-danger fw-semibold">Clave inválida o expirada. Obtén una nueva en openrouter.ai/keys.</span>';
        }
    } catch (e) {
        if (statusEl) statusEl.innerHTML = '<span class="text-danger fw-semibold">Sin conexión para verificar la clave.</span>';
    }
};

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
    const customKeyInput = document.getElementById('custom-openrouter-key');
    
    currentModel = newModel;
    
    localStorage.setItem('agrosmart_ai_model', currentModel);
    localStorage.setItem('jarvis_model', currentModel);
    if (customKeyInput) {
        const cleanKey = customKeyInput.value.trim();
        if (cleanKey) localStorage.setItem('agrosmart_custom_openrouter_key', cleanKey);
        else localStorage.removeItem('agrosmart_custom_openrouter_key');
        openRouterKey = cleanKey;
    }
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
    return [
        `### Diagnóstico Espectral Local: **${report.diagnosis}**`,
        `- **Severidad:** \`${String(report.severity || 'media').toUpperCase()}\` · **Confianza:** ${report.confidence}%`,
        `- **Tejido Sano:** ${m.healthyPct}% | **Clorosis (Amarillamiento):** ${m.chlorosisPct}% | **Necrosis (Tejido dañado):** ${m.necrosisPct}%`,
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
