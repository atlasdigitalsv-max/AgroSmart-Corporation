/**
 * Jarvis - Inteligencia Madre del Sistema AgroSmart Global
 * Requiere: Plan Esmeralda
 * Tecnologías: Web Speech API (Recognition & Synthesis), OpenRouter (G0DM0D3)
 */

class JarvisCore {
    constructor() {
        this.recognition = null;
        this.synthesis = window.speechSynthesis;
        this.isListening = false;
        this.isSpeaking = false;
        
        // Cargar estado de sessionStorage para persistencia cross-page
        this.isAwake = sessionStorage.getItem('jarvis_is_awake') === 'true';
        this.chatHistory = JSON.parse(sessionStorage.getItem('jarvis_history') || '[]');
        this.speechTimeout = null;
        
        // Defaults and saved configs
        this.language = localStorage.getItem('jarvis_language') || 'es-ES';
        this.model = localStorage.getItem('jarvis_model') || 'openrouter/free';
        if (this.model.includes('2.5-flash') || this.model.includes('2.0-flash-001') || this.model.includes('claude-3.5-haiku')) {
            this.model = 'openrouter/free';
            localStorage.setItem('jarvis_model', this.model);
        }
        this.voiceIndex = parseInt(localStorage.getItem('jarvis_voice_index') || '0', 10);
        
        // Clave OpenRouter opcional (configurada por el usuario o CONFIG)
        this.openRouterKey = (typeof CONFIG !== 'undefined' && CONFIG.OPENROUTER_API_KEY)
            ? CONFIG.OPENROUTER_API_KEY
            : (localStorage.getItem('agrosmart_custom_openrouter_key') || ''); 
        
        this.userName = "Usuario";
        this.userRole = "Desconocido";

        this.initRecognition();
        this.createWidget();
        this.unlockAudio();

        // Si venimos de otra página y estaba despierto, mostrarlo inmediatamente
        if (this.isAwake) {
            setTimeout(() => this.updateWidgetState('listening'), 500);
        }

        const resumeSpeech = sessionStorage.getItem('jarvis_resume_speech');
        if (resumeSpeech) {
            sessionStorage.removeItem('jarvis_resume_speech');
            this.appendDrawerMsg('bot', resumeSpeech);
            setTimeout(() => this.speak(resumeSpeech), 600);
        }

        // Reanudar acciones agénticas pendientes tras navegación entre páginas
        setTimeout(() => this.resumePendingAction(), 250);
    }

    async fetchUserName() {
        try {
            if (typeof AuthObj !== 'undefined') {
                const user = await AuthObj.getCurrentUser();
                if (user) {
                    if (user.full_name) {
                        this.userName = user.full_name.split(' ')[0]; // Primer nombre
                    } else if (user.name) {
                        this.userName = user.name.split(' ')[0];
                    }
                    if (user.role) {
                        this.userRole = user.role;
                    }
                    const welcomeEl = document.querySelector('#jarvis-drawer-log .jarvis-msg-bot');
                    if (welcomeEl && welcomeEl.textContent.startsWith('Hola Usuario')) {
                        welcomeEl.innerHTML = `Hola ${this.userName}. Dime o escribe qué deseas hacer en AgroSmart (ej. <em>"Ver la luna en Panamá"</em> o <em>"Planta maíz en San Salvador"</em>).`;
                    }
                }
            }
        } catch(e) {}
    }

    unlockAudio() {
        const unlock = () => {
            if (this.synthesis) {
                const u = new SpeechSynthesisUtterance('');
                u.volume = 0;
                this.synthesis.speak(u);
            }
            document.removeEventListener('click', unlock);
            document.removeEventListener('touchstart', unlock);
            document.removeEventListener('keydown', unlock);
        };
        document.addEventListener('click', unlock);
        document.addEventListener('touchstart', unlock);
        document.addEventListener('keydown', unlock);
    }

    initRecognition() {
        const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SpeechRecognition) return;

        this.recognition = new SpeechRecognition();
        this.recognition.continuous = true;
        this.recognition.interimResults = true; 
        this.recognition.lang = this.language;

        this.recognition.onstart = () => {
            this.isListening = true;
            if (this.isAwake) this.updateWidgetState('listening');
        };

        this.recognition.onresult = (event) => {
            let currentText = '';
            for (let i = event.resultIndex; i < event.results.length; ++i) {
                currentText += event.results[i][0].transcript;
            }
            currentText = currentText.toLowerCase().trim();
            if (!currentText) return;

            // 1. Lógica de Interrupción
            if (this.isSpeaking && currentText.length > 5) {
                this.stopAudio(); // Callar a Jarvis inmediatamente (Web o ElevenLabs)
                this.isSpeaking = false;
                this.setAwakeState(true);
                this.chatHistory.push({ role: "system", content: "(El usuario te interrumpió)" });
                this.updateWidgetState('listening');
                
                // Audio feedback corto
                setTimeout(() => {
                    this.speak("Escuchando.", true);
                }, 50);
            }

            // 2. Detección de Wake Word (Modo Reposo)
            if (!this.isAwake) {
                const normalizedText = currentText.replace(/[^\w\s]/gi, '').toLowerCase();
                // Ultra robusto: Incluye variaciones fonéticas en español e inglés
                const wakeWords = ["jarvis", "yarvis", "harvis", "arvis", "darbis", "llarvis", "yervis", "jervis", "service", "charlis", "yabis", "jarbi", "jarvys", "harbi", "travis", "llabis", "yarbis", "harris", "haris", "yerbis", "arbi", "garvis", "hey jarvis", "oye jarvis", "harvey", "javi", "javis"];
                let detectedWake = wakeWords.find(w => normalizedText.includes(w));
                
                if (detectedWake) {
                    this.setAwakeState(true);
                    this.updateWidgetState('listening');
                    
                    const parts = normalizedText.split(detectedWake);
                    const afterWake = parts.length > 1 ? parts[1].trim() : '';
                    
                    if (afterWake.length > 2) {
                        clearTimeout(this.speechTimeout);
                        this.handleCommand(afterWake); // ¡Ejecución instantánea sin espera!
                    } else {
                        // El usuario solo lo llamó por su nombre: responder de inmediato para confirmar presencia
                        clearTimeout(this.speechTimeout);
                        this.speak("¿Dime?", true);
                        this.speechTimeout = setTimeout(() => {
                            if (this.isAwake && !this.isSpeaking) {
                                this.setAwakeState(false);
                                this.updateWidgetState('idle');
                            }
                        }, 8000);
                    }
                }
            } 
            // 3. Escucha Activa con Timer Acelerado
            else {
                clearTimeout(this.speechTimeout);
                this.updateWidgetState('listening');
                
                const normalizedText = currentText.replace(/[^\w\s]/gi, '').toLowerCase();
                const wakeWords = ["jarvis", "yarvis", "harvis", "arvis", "darbis", "llarvis", "yervis", "jervis", "service", "charlis", "yabis", "jarbi", "jarvys", "harbi", "hey jarvis", "oye jarvis"];
                const isJustWakeWord = wakeWords.includes(normalizedText);

                if (isJustWakeWord) {
                    this.speechTimeout = setTimeout(() => {
                        this.setAwakeState(false);
                        this.updateWidgetState('idle');
                    }, 8000);
                    return;
                }

                // Si la API detecta que la oración terminó oficialmente (isFinal)
                let isFinal = false;
                for (let i = event.resultIndex; i < event.results.length; ++i) {
                    if (event.results[i].isFinal) isFinal = true;
                }

                if (isFinal) {
                    // Procesar inmediatamente si es final y tiene sentido
                    if (currentText.length >= 2) {
                        this.handleCommand(currentText);
                    }
                } else {
                    // Si no es final, esperar solo 1.2 segundos de silencio para una respuesta veloz
                    this.speechTimeout = setTimeout(() => {
                        if (currentText.length >= 2) {
                            this.handleCommand(currentText);
                        }
                    }, 1200);
                }
            }
        };

        this.recognition.onerror = (event) => {
            if (event.error !== 'no-speech') {
                this.setAwakeState(false);
                this.updateWidgetState('idle');
            }
        };

        this.recognition.onend = () => {
            if (!this.isSpeaking && this.synthesis.speaking === false) {
                try {
                    this.recognition.start();
                } catch(e) {}
            } else {
                this.isListening = false;
            }
        };
    }

    setAwakeState(state) {
        this.isAwake = state;
        sessionStorage.setItem('jarvis_is_awake', state ? 'true' : 'false');
    }

    start() {
        if (this.recognition && !this.isListening) {
            try {
                this.recognition.lang = this.language;
                this.recognition.start();
            } catch(e) {}
        }
    }

    stop() {
        if (this.recognition) {
            this.recognition.stop();
            this.isListening = false;
        }
    }

    stopAudio() {
        this.latestSpeakId = null;
        if (this.currentAudio) {
            try {
                this.currentAudio.pause();
                this.currentAudio.currentTime = 0;
            } catch(e) {}
        }
        if (this.synthesis) {
            try { this.synthesis.cancel(); } catch(e) {}
        }
        this.isSpeaking = false;
    }

    speak(text, resumeListeningAfter = true) {
        this.stop(); 
        this.stopAudio();
        
        const speakId = Date.now() + Math.random();
        this.latestSpeakId = speakId;

        const isElevenMaintenance = (typeof CONFIG !== 'undefined' && CONFIG.ELEVENLABS_MAINTENANCE === true);
        const engine = isElevenMaintenance ? 'browser' : (localStorage.getItem('jarvis_voice_engine') || 'browser');
        const elevenKey = localStorage.getItem('elevenlabs_api_key') || ((typeof CONFIG !== 'undefined' && CONFIG.ELEVENLABS_API_KEY) ? CONFIG.ELEVENLABS_API_KEY : '');

        // Si ElevenLabs está activo (no en mantenimiento) y hay clave válida, usar voz hiperrealista
        if (!isElevenMaintenance && engine === 'elevenlabs' && elevenKey && elevenKey.trim() !== '') {
            this.speakWithElevenLabs(text, resumeListeningAfter, speakId, elevenKey.trim());
            return;
        }

        // Usar la voz nativa del navegador web (0 latencia y sin errores de red)
        this.fallbackWebSpeech(text, resumeListeningAfter, speakId);
    }

    async speakWithElevenLabs(text, resumeListeningAfter, speakId, apiKey) {
        this.isSpeaking = true;
        if (resumeListeningAfter) {
            this.updateWidgetState('speaking');
        } else {
            this.updateWidgetState('processing');
        }

        try {
            const voiceId = localStorage.getItem('elevenlabs_voice_id') || ((typeof CONFIG !== 'undefined' && CONFIG.ELEVENLABS_VOICE_ID) ? CONFIG.ELEVENLABS_VOICE_ID : 'pNInz6obpgDQGcFmaJgB');
            const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
                method: 'POST',
                headers: {
                    'Accept': 'audio/mpeg',
                    'xi-api-key': apiKey,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    text: text,
                    model_id: 'eleven_multilingual_v2',
                    voice_settings: {
                        stability: 0.5,
                        similarity_boost: 0.85,
                        style: 0.5,
                        use_speaker_boost: true
                    }
                })
            });

            if (!response.ok) {
                throw new Error("ElevenLabs API status: " + response.status);
            }

            const blob = await response.blob();
            const audioUrl = URL.createObjectURL(blob);
            if (this.currentAudio) {
                try { this.currentAudio.pause(); } catch(e){}
            }
            this.currentAudio = new Audio(audioUrl);

            this.currentAudio.onplay = () => {
                this.isSpeaking = true;
            };

            this.currentAudio.onended = () => {
                if (this.latestSpeakId !== speakId) return;
                this.isSpeaking = false;
                URL.revokeObjectURL(audioUrl);

                if (!resumeListeningAfter) {
                    this.updateWidgetState('processing');
                    return;
                }

                if (!this.isAwake) {
                    this.updateWidgetState('idle');
                } else {
                    this.updateWidgetState('listening');
                    this.start();
                }
            };

            this.currentAudio.onerror = (e) => {
                if (this.latestSpeakId !== speakId) return;
                this.fallbackWebSpeech(text, resumeListeningAfter, speakId);
            };

            await this.currentAudio.play();
        } catch (err) {
            if (err.name === 'AbortError') return; // Ignorar interrupción si el usuario lo calló
            this.fallbackWebSpeech(text, resumeListeningAfter, speakId);
        }
    }

    fallbackWebSpeech(text, resumeListeningAfter, speakId) {
        if (!this.synthesis) return;
        
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = this.language;
        
        const voices = this.synthesis.getVoices();
        const savedVoiceName = localStorage.getItem('jarvis_voice_name');
        let selectedVoice = null;
        
        if (savedVoiceName) {
            selectedVoice = voices.find(v => v.name === savedVoiceName);
        }
        if (!selectedVoice && voices.length > 0 && voices[this.voiceIndex]) {
            selectedVoice = voices[this.voiceIndex];
        }
        if (!selectedVoice && voices.length > 0) {
            selectedVoice = voices.find(v => v.lang.startsWith(this.language.substring(0, 2))) || voices[0];
        }
        if (selectedVoice) {
            utterance.voice = selectedVoice;
            utterance.lang = selectedVoice.lang;
        }

        utterance.onstart = () => {
            this.isSpeaking = true;
            if (resumeListeningAfter) {
                this.updateWidgetState('speaking');
            } else {
                this.updateWidgetState('processing');
            }
        };

        utterance.onend = () => {
            if (this.latestSpeakId !== speakId) return;
            this.isSpeaking = false;
            
            if (!resumeListeningAfter) {
                this.updateWidgetState('processing');
                return;
            }
            
            if (!this.isAwake) {
                this.updateWidgetState('idle');
            } else {
                this.updateWidgetState('listening');
                this.start();
            }
        };

        utterance.onerror = (e) => {
            if (this.latestSpeakId !== speakId) return;
            this.isSpeaking = false;
            if (!resumeListeningAfter) {
                this.updateWidgetState('processing');
                return;
            }
            if (!this.isAwake) {
                this.updateWidgetState('idle');
            } else {
                this.updateWidgetState('listening');
                this.start();
            }
        };

        this.synthesis.speak(utterance);
    }

    async handleCommand(commandText) {
        if (!commandText) return;
        this.stopAudio(); // Silenciar cualquier audio previo
        this.updateWidgetState('processing'); // Cambiar a estado Pensando en silencio total
        try { this.recognition.stop(); } catch(e){} 
        
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
            this.speak("Me encuentro en modo de contingencia por falta de internet. No puedo acceder a mi núcleo de inteligencia central, pero el registro local y el calendario lunar están funcionales.");
            return;
        }

        await this.processWithLLM(commandText);
    }

    getPageContext() {
        try {
            let contextText = '';
            const cards = document.querySelectorAll('.card-body, .summary-card, .info-box, table, .pricing-card');
            cards.forEach(c => { contextText += c.innerText + ' | '; });

            if (contextText.trim().length < 50) {
                const mainContent = document.querySelector('main') || document.querySelector('.container') || document.body;
                contextText = mainContent.innerText;
            }

            contextText = contextText.replace(/\s+/g, ' ').trim();
            if (contextText.length > 2500) {
                contextText = contextText.substring(0, 2500) + '...';
            }
            return contextText;
        } catch (e) {
            return "No se pudo leer la pantalla.";
        }
    }

    async geocodePlace(place) {
        const clean = (place || '').trim();
        const norm = clean.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const fallbacks = {
            'panama': { lat: 8.9824, lng: -79.5199, label: 'Panamá' },
            'ciudad de panama': { lat: 8.9824, lng: -79.5199, label: 'Ciudad de Panamá' },
            'el salvador': { lat: 13.6929, lng: -89.2182, label: 'El Salvador' },
            'san salvador': { lat: 13.6929, lng: -89.2182, label: 'San Salvador' },
            'guatemala': { lat: 14.6349, lng: -90.5069, label: 'Guatemala' },
            'honduras': { lat: 14.0723, lng: -87.1921, label: 'Honduras' },
            'nicaragua': { lat: 12.1150, lng: -86.2362, label: 'Nicaragua' },
            'costa rica': { lat: 9.9281, lng: -84.0907, label: 'Costa Rica' },
            'mexico': { lat: 19.4326, lng: -99.1332, label: 'México' },
            'colombia': { lat: 4.7110, lng: -74.0721, label: 'Colombia' },
            'peru': { lat: -12.0464, lng: -77.0428, label: 'Perú' },
            'ecuador': { lat: -0.1807, lng: -78.4678, label: 'Ecuador' },
            'espana': { lat: 40.4168, lng: -3.7038, label: 'España' },
            'estados unidos': { lat: 38.9072, lng: -77.0369, label: 'Estados Unidos' }
        };

        const exactMatch = Object.entries(fallbacks).find(([k]) => norm === k);
        if (exactMatch) return exactMatch[1];

        if (clean) {
            try {
                const controller = new AbortController();
                const tId = setTimeout(() => controller.abort(), 2000);
                const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(clean)}&limit=1`, { signal: controller.signal });
                clearTimeout(tId);
                if (r.ok) {
                    const data = await r.json();
                    if (Array.isArray(data) && data.length > 0) {
                        return { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon), label: clean };
                    }
                }
            } catch (e) {}
        }

        for (const [k, coords] of Object.entries(fallbacks)) {
            if (norm.includes(k)) return coords;
        }
        return { lat: 13.6929, lng: -89.2182, label: clean || 'Tu Ubicación' };
    }

    parseTagParams(attrStr) {
        const params = {};
        const regex = /(\w+)\s*=\s*"([^"]*)"/g;
        let m;
        while ((m = regex.exec(attrStr || '')) !== null) {
            params[m[1].toLowerCase()] = m[2];
        }
        return params;
    }

    extractPlaceFromText(rawText) {
        const m = (rawText || '').match(/\b(?:en|de|para)\s+([A-ZÁÉÍÓÚÑa-záéíóúñ][A-ZÁÉÍÓÚÑa-záéíóúñ\s]{1,28}?)(?:\s+(?:y|para|con|hoy|mañana)|[.,?!]|$)/i);
        if (!m) return '';
        const candidate = m[1].trim();
        const stopWords = ['el mapa', 'la plataforma', 'el sistema', 'agrosmart', 'tiempo real', 'mi finca'];
        if (stopWords.includes(candidate.toLowerCase())) return '';
        return candidate;
    }

    extractCropFromText(rawText) {
        const norm = (rawText || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        if (window.CROP_CATALOG) {
            const match = Object.values(window.CROP_CATALOG).find(c => {
                const cn = (c.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                const base = cn.split('(')[0].trim();
                return (cn && norm.includes(cn)) || (base && base.length >= 3 && norm.includes(base));
            });
            if (match) return match.name;
        }
        const common = ['maiz', 'cafe', 'frijol', 'tomate', 'arroz', 'cacao', 'aguacate', 'papa', 'cebolla', 'chile', 'platano', 'trigo', 'sorgo', 'sandia'];
        const found = common.find(c => norm.includes(c));
        return found ? (found.charAt(0).toUpperCase() + found.slice(1)) : 'Maíz';
    }

    handleLocalIntent(rawText) {
        const t = (rawText || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

        if (t.includes('adios') || t.includes('apagate') || t.includes('eso es todo') || t.includes('chao') || t.includes('descansa')) {
            return `Hasta pronto, ${this.userName}. Quedo en espera. [SLEEP]`;
        }
        if (t.includes('cerrar sesion') || t.includes('salir de la cuenta')) {
            return `Cerrando tu sesión de forma segura. [LOGOUT]`;
        }
        if (t.includes('luna') || t.includes('lunar')) {
            const place = this.extractPlaceFromText(rawText) || 'El Salvador';
            return `Consultando el ciclo lunar en ${place}. [MOON_ANALYZE: location="${place}"]`;
        }
        if (t.includes('planta') || t.includes('siembra') || t.includes('sembrar') || t.includes('registra un cultivo') || t.includes('registrar cultivo') || t.includes('crea un cultivo')) {
            const cropName = this.extractCropFromText(rawText);
            const place = this.extractPlaceFromText(rawText);
            return `Registrando tu parcela de ${cropName}${place ? ' en ' + place : ''}. [PLANT_CROP: name="${cropName}" location="${place}" submit="true"]`;
        }
        if (t.includes('clima') || t.includes('temperatura') || t.includes('lluvia') || t.includes('pronostico')) {
            const place = this.extractPlaceFromText(rawText) || 'El Salvador';
            return `Consultando el clima en ${place}. [QUERY_WEATHER: location="${place}"]`;
        }
        if (t.includes('mis cultivos') || t.includes('que cultivos tengo') || t.includes('cuantos cultivos')) {
            return `Revisando tus cultivos registrados. [QUERY_CROPS]`;
        }
        if (t.includes('tareas') || t.includes('pendientes') || t.includes('actividades') || t.includes('recordatorios')) {
            return `Consultando tus actividades agrícolas pendientes. [QUERY_TASKS]`;
        }
        if (t.includes('capa ') || t.includes('ndvi') || t.includes('radar') || t.includes('terremotos') || t.includes('incendios')) {
            const layerMap = { 'ndvi': 'ndvi', 'radar': 'radar', 'lluvia': 'precip', 'nubes': 'clouds', 'humedad': 'soil', 'temperatura': 'temp', 'terremoto': 'earthquakes', 'incendio': 'fires', 'relieve': 'topo' };
            const foundLayer = Object.keys(layerMap).find(k => t.includes(k)) || 'ndvi';
            return `Activando capa satelital ${layerMap[foundLayer]}. [MAP_ACTION: action="layer" layer="${layerMap[foundLayer]}"]`;
        }
        if (t.includes('publica en agrored') || t.includes('publicar en agrored')) {
            const body = rawText.replace(/.*publica(?:r)? en agrored\s*:?\s*/i, '').trim() || 'Actualización de campo desde AgroSmart.';
            return `Publicando tu mensaje en AgroRed. [POST_AGRORED: text="${body.replace(/"/g, '')}"]`;
        }
        if (t.includes('ubica') || t.includes('ubicacion') || t.includes('gps') || t.includes('donde estoy')) {
            return `Localizando tu posición en el satélite ahora mismo. [LOCATE_MAP]`;
        }
        if (t.includes('dron') || t.includes('drone') || t.includes('agrodrones')) {
            return `Abriendo AgroDrones del Plan Esmeralda. [NAVIGATE:drones.html]`;
        }
        if (t.includes('eleven') || t.includes('voz neural')) {
            return `El motor ElevenLabs se encuentra en mantenimiento hasta nuevo aviso. Estoy operando con la voz nativa del sistema sin interrupciones.`;
        }
        if (t.includes('inicio') || t.includes('dashboard') || t.includes('panel')) {
            return `Abriendo el panel principal. [NAVIGATE:dashboard.html]`;
        }
        if (t.includes('catalogo')) {
            return `Abriendo el catálogo de cultivos. [NAVIGATE:catalog.html]`;
        }
        if (t.includes('registrar') || t.includes('nueva parcela')) {
            return `Abriendo el registro de parcelas. [NAVIGATE:crop_create.html]`;
        }
        if (t.includes('agrored') || t.includes('red social')) {
            return `Abriendo AgroRed. [NAVIGATE:agrored.html]`;
        }
        if (t.includes('agro ia') || t.includes('chat')) {
            return `Abriendo Agro IA. [NAVIGATE:ai_chat.html]`;
        }
        if (t.includes('servicio') || t.includes('plan') || t.includes('membre')) {
            return `Abriendo planes y servicios. [NAVIGATE:services.html]`;
        }
        if (t.includes('soporte') || t.includes('ayuda')) {
            return `Abriendo soporte técnico. [NAVIGATE:soporte.html]`;
        }
        if (t.includes('admin')) {
            return `Abriendo el panel de administración. [NAVIGATE:admin_panel.html]`;
        }
        return `Hola ${this.userName}, soy Jarvis. Puedo analizar la luna en cualquier país, plantar cultivos en tu finca, consultar el clima, revisar tus parcelas o navegar a cualquier apartado.`;
    }

    async executeMoonAnalyze(params) {
        const location = params.location || 'El Salvador';
        const dateStr = params.date || new Date().toISOString().split('T')[0];
        const currentBase = window.location.pathname.split('/').pop() || 'index.html';

        if (currentBase !== 'moon_calendar.html') {
            sessionStorage.setItem('jarvis_pending_action', JSON.stringify({ type: 'MOON_ANALYZE', location, date: dateStr }));
            this.speakAndLog(`Abriendo el calendario lunar para consultar ${location}.`, false);
            setTimeout(() => { window.location.href = 'moon_calendar.html'; }, 600);
            return true;
        }

        const coords = await this.geocodePlace(location);
        for (let i = 0; i < 20 && typeof window.jarvisAnalyzeMoonLocation !== 'function'; i++) {
            await new Promise(r => setTimeout(r, 200));
        }
        if (typeof window.jarvisAnalyzeMoonLocation === 'function') {
            const res = await window.jarvisAnalyzeMoonLocation(coords.lat, coords.lng, dateStr, coords.label);
            const spoken = `En ${coords.label}, la fase lunar actual es ${res.phase} con ${res.illumination} por ciento de iluminación. Amanecer a las ${res.sunrise} y atardecer a las ${res.sunset}. Recomendación agrícola: ${res.advice}`;
            this.chatHistory.push({ role: 'assistant', content: spoken });
            sessionStorage.setItem('jarvis_history', JSON.stringify(this.chatHistory));
            this.speakAndLog(spoken, true);
            return true;
        }
        return false;
    }

    async executePlantCrop(params) {
        const cropName = params.name || 'Maíz';
        const location = params.location || '';
        const dateStr = params.date || new Date().toISOString().split('T')[0];
        const description = params.description || `Parcela de ${cropName} registrada por Jarvis${location ? ' en ' + location : ''}.`;
        const shouldSubmit = params.submit !== 'false';
        const currentBase = window.location.pathname.split('/').pop() || 'index.html';

        if (currentBase !== 'crop_create.html') {
            sessionStorage.setItem('jarvis_pending_action', JSON.stringify({
                type: 'PLANT_CROP', name: cropName, location, date: dateStr, description, submit: shouldSubmit
            }));
            this.speakAndLog(`Yendo a registrar tu cultivo de ${cropName}${location ? ' en ' + location : ''}.`, false);
            setTimeout(() => { window.location.href = 'crop_create.html'; }, 600);
            return true;
        }

        const nameEl = document.getElementById('name');
        const descEl = document.getElementById('description');
        const dateEl = document.getElementById('sowing_date');
        if (nameEl) {
            nameEl.value = cropName;
            nameEl.dispatchEvent(new Event('input', { bubbles: true }));
            if (typeof selectFromCatalog === 'function' && window.CROP_CATALOG) {
                const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
                const target = norm(cropName);
                const matchKey = Object.keys(window.CROP_CATALOG).find(k => {
                    const cn = norm(window.CROP_CATALOG[k].name);
                    return cn === target || cn.includes(target) || target.includes(cn.split('(')[0].trim());
                });
                if (matchKey) selectFromCatalog(window.CROP_CATALOG[matchKey]);
            }
        }
        if (descEl) descEl.value = description;
        if (dateEl) dateEl.value = dateStr;

        if (location) {
            const coords = await this.geocodePlace(location);
            if (typeof window.jarvisSetLocation === 'function') {
                window.jarvisSetLocation(coords.lat, coords.lng);
            } else {
                const latEl = document.getElementById('latitude');
                const lngEl = document.getElementById('longitude');
                if (latEl) latEl.value = coords.lat.toFixed(6);
                if (lngEl) lngEl.value = coords.lng.toFixed(6);
            }
        }

        if (shouldSubmit) {
            await new Promise(r => setTimeout(r, 350));
            const form = document.getElementById('crop-form');
            if (form) {
                sessionStorage.setItem('jarvis_resume_speech', `Listo ${this.userName}, he plantado y guardado tu cultivo de ${cropName}${location ? ' en ' + location : ''} con su plan de abonado.`);
                form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
                return true;
            }
        }
        this.speakAndLog(`He completado los datos de ${cropName}.`, true);
        return true;
    }

    async executeQueryWeather(params) {
        const location = params.location || 'El Salvador';
        const coords = await this.geocodePlace(location);
        try {
            const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lng}&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&timezone=auto`);
            const data = await res.json();
            if (data && data.current) {
                const c = data.current;
                const maxT = data.daily?.temperature_2m_max?.[0] ?? c.temperature_2m;
                const minT = data.daily?.temperature_2m_min?.[0] ?? c.temperature_2m;
                const msg = `El clima en ${coords.label} está a ${Math.round(c.temperature_2m)} grados, con ${Math.round(c.relative_humidity_2m)} por ciento de humedad, viento de ${Math.round(c.wind_speed_10m)} kilómetros por hora y temperaturas entre ${Math.round(minT)} y ${Math.round(maxT)} grados.`;
                this.chatHistory.push({ role: 'assistant', content: msg });
                sessionStorage.setItem('jarvis_history', JSON.stringify(this.chatHistory));
                this.speakAndLog(msg, true);
                return true;
            }
        } catch (e) {}
        this.speakAndLog(`No pude obtener el clima de ${coords.label} en este instante.`, true);
        return true;
    }

    async executeQueryCrops() {
        try {
            const user = typeof AuthObj !== 'undefined' ? await AuthObj.getCurrentUser() : null;
            const crops = user && window.DB ? await window.DB.getAllCrops(user) : [];
            let msg;
            if (!crops || crops.length === 0) {
                msg = `Aún no tienes cultivos registrados en tu finca. Si quieres, dime "planta maíz" y lo registro por ti.`;
            } else {
                const sample = crops.slice(0, 5).map(c => c.name).join(', ');
                msg = `Tienes ${crops.length} parcelas registradas, incluyendo: ${sample}.`;
            }
            this.chatHistory.push({ role: 'assistant', content: msg });
            sessionStorage.setItem('jarvis_history', JSON.stringify(this.chatHistory));
            this.speakAndLog(msg, true);
        } catch (e) {
            this.speakAndLog(`No pude consultar tus cultivos en este momento.`, true);
        }
        return true;
    }

    async executeQueryTasks() {
        try {
            const user = typeof AuthObj !== 'undefined' ? await AuthObj.getCurrentUser() : null;
            const acts = user && window.DB && window.DB.getCropActivitiesByUser ? await window.DB.getCropActivitiesByUser(user.id) : [];
            const pending = (acts || []).filter(a => a.status === 'pendiente' || a.status === 'reprogramado');
            let msg;
            if (pending.length === 0) {
                msg = `No tienes actividades agrícolas pendientes por ahora.`;
            } else {
                const next = pending[0];
                msg = `Tienes ${pending.length} actividades pendientes. La próxima es ${next.activity_type || 'cuidado agrícola'} programada para el ${next.scheduled_date || 'próximo ciclo'}.`;
            }
            this.chatHistory.push({ role: 'assistant', content: msg });
            sessionStorage.setItem('jarvis_history', JSON.stringify(this.chatHistory));
            this.speakAndLog(msg, true);
        } catch (e) {
            this.speakAndLog(`No pude leer tus recordatorios pendientes.`, true);
        }
        return true;
    }

    async executeMapAction(params) {
        const currentBase = window.location.pathname.split('/').pop() || 'index.html';
        if (currentBase !== 'dashboard.html') {
            sessionStorage.setItem('jarvis_pending_action', JSON.stringify({ type: 'MAP_ACTION', ...params }));
            this.speakAndLog(`Abriendo el monitor satelital para ejecutar esa acción.`, false);
            setTimeout(() => { window.location.href = 'dashboard.html'; }, 600);
            return true;
        }
        if (params.action === 'layer' && params.layer) {
            const btn = document.querySelector(`.windy-layer-btn[data-layer="${params.layer}"]`);
            if (btn) btn.click();
            this.speakAndLog(`Capa satelital ${params.layer} actualizada en el mapa 3D.`, true);
            return true;
        }
        if (params.action === 'search' && params.query) {
            const coords = await this.geocodePlace(params.query);
            if (window.viewer && typeof Cesium !== 'undefined') {
                window.viewer.camera.flyTo({ destination: Cesium.Cartesian3.fromDegrees(coords.lng, coords.lat, 12000.0) });
            }
            this.speakAndLog(`Enfocando el satélite sobre ${coords.label}.`, true);
            return true;
        }
        if (typeof window.geolocateMe === 'function') window.geolocateMe();
        this.speakAndLog(`Ubicándote en el satélite.`, true);
        return true;
    }

    async executePostAgroRed(params) {
        const text = (params.text || '').trim();
        if (!text) return false;
        const user = typeof AuthObj !== 'undefined' ? await AuthObj.getCurrentUser() : null;
        if (user && window.DB && window.DB.createPost) {
            await window.DB.createPost(user.id, text, null);
            const currentBase = window.location.pathname.split('/').pop() || 'index.html';
            if (currentBase === 'agrored.html' && typeof loadFeed === 'function') {
                await loadFeed();
            }
            this.speakAndLog(`Publicación enviada a AgroRed correctamente.`, true);
            return true;
        }
        return false;
    }

    async resumePendingAction() {
        const raw = sessionStorage.getItem('jarvis_pending_action');
        if (!raw) return;
        sessionStorage.removeItem('jarvis_pending_action');
        try {
            const action = JSON.parse(raw);
            if (action.type === 'MOON_ANALYZE') await this.executeMoonAnalyze(action);
            else if (action.type === 'PLANT_CROP') await this.executePlantCrop(action);
            else if (action.type === 'MAP_ACTION') await this.executeMapAction(action);
            else if (action.type === 'POST_AGRORED') await this.executePostAgroRed(action);
        } catch (e) {}
    }

    speakAndLog(spokenText, resumeListeningAfter = true) {
        this.appendDrawerMsg('bot', spokenText);
        this.speak(spokenText, resumeListeningAfter);
    }

    async processWithLLM(text) {
        const pageInfo = this.getPageContext();
        const todayIso = new Date().toISOString().split('T')[0];

        const systemPrompt = `Eres Jarvis, el agente autónomo central de AgroSmart Global. Puedes EJECUTAR acciones reales en toda la plataforma.
Equipo creador (Agencia Atlas Digital): Kevin Antonio (Toño), Bryan Carranza, Neftaly Fuentes, Adaly Campos y Omar Ventura.
NOTA DE MANTENIMIENTO: ElevenLabs AI está EN MANTENIMIENTO hasta nuevo aviso; operas con voz nativa del navegador.
Usuario: ${this.userName} (${this.userRole}). Fecha actual: ${todayIso}. Idioma obligatorio: ${this.language}.

VISIÓN ACTUAL EN PANTALLA:
"""
${pageInfo}
"""

ACCIONES AGÉNTICAS EJECUTABLES (INCLUYE LA ETIQUETA EXACTA EN TU RESPUESTA CUANDO EL USUARIO PIDA HACER ALGO):
1. VER LUNA EN CUALQUIER LUGAR (navega, geocodifica, calcula fase lunar y la lee):
   [MOON_ANALYZE: location="Panamá" date="${todayIso}"]
2. PLANTAR / REGISTRAR CULTIVO COMPLETO (navega, llena formulario, ubica en mapa y guarda):
   [PLANT_CROP: name="Maíz" description="Sembradío de maíz" location="Panamá" date="${todayIso}" submit="true"]
3. CONSULTAR CLIMA REAL EN VIVO DE CUALQUIER LUGAR:
   [QUERY_WEATHER: location="Panamá"]
4. CONSULTAR CULTIVOS O TAREAS DEL USUARIO:
   [QUERY_CROPS] o [QUERY_TASKS]
5. MAPA 3D / CAPAS SATELITALES (radar, precip, clouds, ndvi, soil, temp, earthquakes, fires, topo):
   [MAP_ACTION: action="layer" layer="ndvi"] o [MAP_ACTION: action="search" query="Panamá"] o [LOCATE_MAP]
6. PUBLICAR EN AGRORED:
   [POST_AGRORED: text="Texto de la publicación"]
7. NAVEGAR A CUALQUIER APARTADO [NAVIGATE:ruta]:
   dashboard.html, drones.html, catalog.html, crop_create.html, moon_calendar.html, agrored.html, plan_dashboard.html, ai_chat.html, admin_panel.html, global_performance.html, services.html, about.html, soporte.html, manual_usuario.html, contact.html
8. CERRAR SESIÓN [LOGOUT] o DESPEDIDA [SLEEP].

REGLAS:
- Sé breve y directo (1-2 frases en texto plano, SIN markdown ni asteriscos).
- Si el usuario pide hacer una acción (ver luna en X, plantar cultivo Y, clima en Z, consultar cultivos), emite SIEMPRE la etiqueta correspondiente.`;

        this.appendDrawerMsg('user', text);
        this.chatHistory.push({ role: "user", content: text });
        if (this.chatHistory.length > 6) {
            this.chatHistory = this.chatHistory.slice(this.chatHistory.length - 6);
        }
        sessionStorage.setItem('jarvis_history', JSON.stringify(this.chatHistory));

        try {
            let aiText = null;

            // 1. Primer intento: OpenRouter sólo si existe clave válida configurada
            const activeOpenRouterKey = this.openRouterKey || localStorage.getItem('agrosmart_custom_openrouter_key') || '';
            if (activeOpenRouterKey.trim() !== '') {
                const modelsToTry = [...new Set([
                    this.model,
                    'openrouter/free',
                    'nvidia/nemotron-3.5-lightning:free',
                    'openai/gpt-4o-mini'
                ])];

                for (const tryModel of modelsToTry) {
                    if (aiText) break;
                    try {
                        const controller = new AbortController();
                        const timeoutId = setTimeout(() => controller.abort(), 4500);
                        
                        const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
                            method: "POST",
                            headers: {
                                "Authorization": `Bearer ${activeOpenRouterKey.trim()}`,
                                "HTTP-Referer": window.location.href,
                                "X-Title": "AgroSmart",
                                "Content-Type": "application/json"
                            },
                            body: JSON.stringify({
                                model: tryModel,
                                messages: [
                                    { role: "system", content: systemPrompt },
                                    ...this.chatHistory
                                ],
                                max_tokens: 140,
                                temperature: 0.3
                            }),
                            signal: controller.signal
                        });
                        clearTimeout(timeoutId);
                        
                        if (response.ok) {
                            const data = await response.json();
                            if (data.choices && data.choices.length > 0) {
                                aiText = data.choices[0].message.content;
                            }
                        } else if (response.status === 401) {
                            break;
                        }
                    } catch (e) {}
                }
            }

            // 2. Segundo intento de respaldo: OpenAI Oficial si tiene clave
            if (!aiText && typeof CONFIG !== 'undefined' && CONFIG.OPENAI_API_KEY && CONFIG.OPENAI_API_KEY.trim() !== '') {
                try {
                    const controller = new AbortController();
                    const timeoutId = setTimeout(() => controller.abort(), 3500);
                    
                    const res = await fetch("https://api.openai.com/v1/chat/completions", {
                        method: "POST",
                        headers: {
                            "Authorization": `Bearer ${CONFIG.OPENAI_API_KEY.trim()}`,
                            "Content-Type": "application/json"
                        },
                        body: JSON.stringify({
                            model: "gpt-4o-mini",
                            messages: [
                                { role: "system", content: systemPrompt },
                                ...this.chatHistory
                            ],
                            max_tokens: 140,
                            temperature: 0.3
                        }),
                        signal: controller.signal
                    });
                    clearTimeout(timeoutId);
                    
                    if (res.ok) {
                        const data = await res.json();
                        if (data.choices && data.choices.length > 0) {
                            aiText = data.choices[0].message.content;
                        }
                    }
                } catch (e) {}
            }

            // 3. Motor local determinista de respaldo (si falla red o clave)
            if (!aiText) {
                aiText = this.handleLocalIntent(text);
            }

            // Seguridad agéntica: si el LLM olvidó emitir la etiqueta para una petición explícita de Luna/Plantar, inyectar la etiqueta local
            if (!/\[(MOON_ANALYZE|PLANT_CROP|QUERY_WEATHER|QUERY_CROPS|QUERY_TASKS|MAP_ACTION|POST_AGRORED|NAVIGATE|LOCATE_MAP|LOGOUT|SLEEP)/.test(aiText)) {
                const localCheck = this.handleLocalIntent(text);
                if (/\[(MOON_ANALYZE|PLANT_CROP|QUERY_WEATHER|QUERY_CROPS|QUERY_TASKS|MAP_ACTION|POST_AGRORED|LOGOUT)/.test(localCheck)) {
                    aiText = localCheck;
                }
            }

            if (aiText) {
                const moonMatch = aiText.match(/\[MOON_ANALYZE:([^\]]*)\]/);
                if (moonMatch) {
                    const params = this.parseTagParams(moonMatch[1]);
                    if (await this.executeMoonAnalyze(params)) return;
                }

                const plantMatch = aiText.match(/\[PLANT_CROP:([^\]]*)\]/);
                if (plantMatch) {
                    const params = this.parseTagParams(plantMatch[1]);
                    if (await this.executePlantCrop(params)) return;
                }

                const weatherMatch = aiText.match(/\[QUERY_WEATHER:([^\]]*)\]/);
                if (weatherMatch) {
                    const params = this.parseTagParams(weatherMatch[1]);
                    await this.executeQueryWeather(params);
                    return;
                }

                if (aiText.includes('[QUERY_CROPS]')) {
                    await this.executeQueryCrops();
                    return;
                }

                if (aiText.includes('[QUERY_TASKS]')) {
                    await this.executeQueryTasks();
                    return;
                }

                const mapMatch = aiText.match(/\[MAP_ACTION:([^\]]*)\]/);
                if (mapMatch) {
                    const params = this.parseTagParams(mapMatch[1]);
                    if (await this.executeMapAction(params)) return;
                }

                const postMatch = aiText.match(/\[POST_AGRORED:([^\]]*)\]/);
                if (postMatch) {
                    const params = this.parseTagParams(postMatch[1]);
                    if (await this.executePostAgroRed(params)) return;
                }

                if (aiText.includes('[LOGOUT]') && typeof AuthObj !== 'undefined' && AuthObj.logout) {
                    this.speakAndLog('Cerrando sesión.', false);
                    setTimeout(() => AuthObj.logout(), 700);
                    return;
                }
                
                // Parse SET_FIELD commands
                const fieldRegex = /\[SET_FIELD:\s*([^=]+)="([^"]+)"\]/g;
                let fieldMatch;
                let hadSetFields = false;
                while ((fieldMatch = fieldRegex.exec(aiText)) !== null) {
                    hadSetFields = true;
                    const fieldId = fieldMatch[1].trim();
                    const value = fieldMatch[2].trim();
                    const el = document.getElementById(fieldId);
                    if (el) {
                        el.value = value;
                        el.dispatchEvent(new Event('input', { bubbles: true }));
                        el.dispatchEvent(new Event('change', { bubbles: true }));
                        
                        // Extra hook for Catalog selection
                        if (fieldId === 'name' && typeof selectFromCatalog === 'function' && window.CROP_CATALOG) {
                            const normalize = (s) => (s || "").toLowerCase().trim();
                            const pName = normalize(value);
                            const matchKey = Object.keys(window.CROP_CATALOG).find(k => normalize(window.CROP_CATALOG[k].name) === pName || pName.includes(normalize(window.CROP_CATALOG[k].name)));
                            if (matchKey) {
                                selectFromCatalog(window.CROP_CATALOG[matchKey]);
                            }
                        }
                    }
                }
                // Parse LOCATE_MAP
                if (aiText.includes('[LOCATE_MAP]')) {
                    aiText = aiText.replace(/\[LOCATE_MAP\]/g, '');
                    if (typeof window.geolocateMe === 'function') {
                        // Vuela a la posición actual
                        window.geolocateMe();
                        // Agregar lógica visual: después de 3.5 segundos, limpiar el polígono si no está dibujando
                        setTimeout(() => {
                            const clearBtn = document.getElementById('btn-clear-polygon');
                            if (clearBtn) clearBtn.click();
                        }, 3500);
                    }
                }

                // Clean the tags from text
                aiText = aiText.replace(/\[SET_FIELD:[^\]]+\]/g, '');

                // Parse Navigation
                const navMatch = aiText.match(/\[NAVIGATE:(.*?)\]/);
                if (navMatch) {
                    const route = navMatch[1].trim();
                    const routeBase = route.split('?')[0];
                    const currentBase = window.location.pathname.split('/').pop() || 'index.html';
                    const hasSetFields = hadSetFields;
                    
                    if (routeBase === currentBase && hasSetFields) {
                        // Skip navigation to avoid reloading and clearing the fields just set
                        aiText = aiText.replace(/\[NAVIGATE:(.*?)\]/, '').replace(/[*_#`~]/g, '').trim();
                    } else {
                        const cleanText = aiText.replace(/\[NAVIGATE:(.*?)\]/, '').replace(/[*_#`~]/g, '').trim();
                        
                        this.chatHistory.push({ role: "assistant", content: `(Acción ejecutada: Redirigir a ${route})` });
                        sessionStorage.setItem('jarvis_history', JSON.stringify(this.chatHistory));
                        
                        if (cleanText.length > 3) {
                            sessionStorage.setItem('jarvis_resume_speech', cleanText);
                        }
                        
                        this.speak(`Enseguida, ${this.userName}.`);
                        
                        const checkSpeaking = setInterval(() => {
                            if (!this.synthesis.speaking) {
                                clearInterval(checkSpeaking);
                                window.location.href = route;
                            }
                        }, 200);
                        return;
                    }
                } 

                // Parse Sleep
                if (aiText.includes('[SLEEP]')) {
                    aiText = aiText.replace('[SLEEP]', '').trim();
                    this.setAwakeState(false);
                    sessionStorage.removeItem('jarvis_history');
                    this.chatHistory = [];
                }

                this.chatHistory.push({ role: "assistant", content: aiText });
                sessionStorage.setItem('jarvis_history', JSON.stringify(this.chatHistory));
                
                // Limpiar Markdown u otros símbolos extraños antes de hablar para evitar que lea "asterisco"
                const spokenText = aiText.replace(/\[[A-Z_]+[^\]]*\]/g, '').replace(/[*_#`~]/g, '').trim();
                this.speakAndLog(spokenText || 'Listo.');
            } else {
                this.speakAndLog("No pude procesar eso.");
            }
        } catch (error) {
            this.speakAndLog("Error en la matriz de conexión.");
        }
    }

    goodbyeAndSleep() {
        this.stopAudio();
        try { if (this.recognition) this.recognition.stop(); } catch(e){}
        this.toggleDrawer(false);
        this.setAwakeState(false);
        this.updateWidgetState('idle');
    }

    createWidget() {
        if (document.getElementById('jarvis-siri-widget')) return;

        const widget = document.createElement('div');
        widget.id = 'jarvis-siri-widget';
        widget.className = 'jarvis-orb-shell';
        widget.title = 'Jarvis — Asistente Ejecutivo AgroSmart';
        widget.innerHTML = `
            <div class="jarvis-core-dot">
                <i class="bi bi-soundwave"></i>
            </div>
            <span class="jarvis-status-label">Jarvis</span>
            <div class="jarvis-inline-controls">
                <button id="jarvis-mute-btn" class="jarvis-pill-btn warn" style="display: none;" title="Silenciar voz"><i class="bi bi-stop-fill"></i></button>
                <button id="jarvis-settings-btn" class="jarvis-pill-btn" title="Ajustes de Jarvis"><i class="bi bi-sliders"></i></button>
                <button id="jarvis-power-btn" class="jarvis-pill-btn danger" title="Minimizar"><i class="bi bi-x-lg"></i></button>
            </div>
        `;
        document.body.appendChild(widget);

        const drawer = document.createElement('div');
        drawer.id = 'jarvis-command-drawer';
        drawer.className = 'jarvis-drawer';
        drawer.innerHTML = `
            <div class="jarvis-drawer-header">
                <div class="d-flex align-items-center gap-2">
                    <span class="rounded-circle d-inline-block" style="width:8px;height:8px;background:#10b981;"></span>
                    <span class="fw-bold" style="font-size:13px;letter-spacing:0.4px;">JARVIS</span>
                    <span class="badge bg-white bg-opacity-10 text-white-50" style="font-size:10px;font-weight:500;">Agente Autónomo</span>
                </div>
                <div class="d-flex align-items-center gap-1">
                    <button type="button" id="jarvis-drawer-mic" class="jarvis-pill-btn" title="Activar voz"><i class="bi bi-mic"></i></button>
                    <button type="button" id="jarvis-drawer-settings" class="jarvis-pill-btn" title="Configuración"><i class="bi bi-gear"></i></button>
                    <button type="button" id="jarvis-drawer-close" class="jarvis-pill-btn" title="Cerrar"><i class="bi bi-x"></i></button>
                </div>
            </div>
            <div id="jarvis-drawer-log" class="jarvis-drawer-log">
                <div class="jarvis-msg-bot">Hola ${this.userName}. Dime o escribe qué deseas hacer en AgroSmart (ej. <em>"Ver la luna en Panamá"</em> o <em>"Planta maíz en San Salvador"</em>).</div>
            </div>
            <div class="jarvis-quick-chips">
                <button type="button" class="jarvis-chip" data-cmd="Quiero ver la luna en Panamá y dime">🌙 Luna en Panamá</button>
                <button type="button" class="jarvis-chip" data-cmd="Planta maíz en Panamá">🌱 Plantar Maíz</button>
                <button type="button" class="jarvis-chip" data-cmd="¿Cómo está el clima en Panamá?">🌤️ Clima Panamá</button>
                <button type="button" class="jarvis-chip" data-cmd="¿Qué cultivos tengo?">📋 Mis Cultivos</button>
            </div>
            <form id="jarvis-drawer-form" class="jarvis-drawer-form">
                <input id="jarvis-drawer-input" type="text" class="jarvis-drawer-input" placeholder="Indícale qué hacer a Jarvis..." autocomplete="off">
                <button type="submit" class="jarvis-drawer-send" title="Enviar orden"><i class="bi bi-arrow-up"></i></button>
            </form>
        `;
        document.body.appendChild(drawer);

        document.getElementById('jarvis-mute-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            if (this.isSpeaking) {
                this.stopAudio();
                this.updateWidgetState('listening');
                this.start();
            }
        });

        document.getElementById('jarvis-settings-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.openSettingsModal();
        });

        document.getElementById('jarvis-power-btn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            this.goodbyeAndSleep();
        });

        widget.addEventListener('click', (e) => {
            if (e.target.closest('button')) return;
            this.toggleDrawer();
        });

        document.getElementById('jarvis-drawer-close')?.addEventListener('click', () => this.toggleDrawer(false));
        document.getElementById('jarvis-drawer-settings')?.addEventListener('click', () => this.openSettingsModal());
        document.getElementById('jarvis-drawer-mic')?.addEventListener('click', () => {
            this.setAwakeState(true);
            this.updateWidgetState('listening');
            this.start();
            this.appendDrawerMsg('bot', 'Escuchando por voz...');
        });

        drawer.querySelectorAll('.jarvis-chip').forEach(chip => {
            chip.addEventListener('click', () => {
                const cmd = chip.getAttribute('data-cmd');
                if (cmd) this.handleCommand(cmd);
            });
        });

        document.getElementById('jarvis-drawer-form')?.addEventListener('submit', (e) => {
            e.preventDefault();
            const inp = document.getElementById('jarvis-drawer-input');
            const val = (inp?.value || '').trim();
            if (!val) return;
            inp.value = '';
            this.handleCommand(val);
        });
    }

    toggleDrawer(forceState = null) {
        const drawer = document.getElementById('jarvis-command-drawer');
        if (!drawer) return;
        const willOpen = forceState !== null ? forceState : !drawer.classList.contains('open');
        drawer.classList.toggle('open', willOpen);
        if (willOpen) {
            setTimeout(() => document.getElementById('jarvis-drawer-input')?.focus(), 120);
        }
    }

    appendDrawerMsg(sender, text) {
        const log = document.getElementById('jarvis-drawer-log');
        if (!log || !text) return;
        const clean = text.replace(/\[[A-Z_]+[^\]]*\]/g, '').trim();
        if (!clean) return;
        const div = document.createElement('div');
        div.className = sender === 'user' ? 'jarvis-msg-user' : 'jarvis-msg-bot';
        div.textContent = clean;
        log.appendChild(div);
        log.scrollTop = log.scrollHeight;
    }

    updateWidgetState(state) {
        const widget = document.getElementById('jarvis-siri-widget');
        const textObj = widget ? widget.querySelector('.jarvis-status-label') : null;
        const muteBtn = document.getElementById('jarvis-mute-btn');
        
        if (widget) {
            if (state === 'idle') {
                widget.className = 'jarvis-orb-shell';
                if (textObj) textObj.textContent = 'Jarvis';
                if (muteBtn) muteBtn.style.display = 'none';
            } else {
                widget.className = `jarvis-orb-shell expanded ${state}`;
                if (textObj) {
                    if (state === 'listening') textObj.textContent = 'Escuchando...';
                    if (state === 'processing') textObj.textContent = 'Ejecutando...';
                    if (state === 'speaking') textObj.textContent = 'Jarvis';
                }
                if (muteBtn) {
                    muteBtn.style.display = (state === 'speaking') ? 'flex' : 'none';
                }
            }
        }
    }

    openSettingsModal() {
        if (typeof Swal === 'undefined') return;

        // Populate voices for select
        const voices = this.synthesis.getVoices();
        const savedVoiceName = localStorage.getItem('jarvis_voice_name');
        let voiceOptions = '';
        voices.forEach((v, index) => {
            const selected = (savedVoiceName ? v.name === savedVoiceName : index === this.voiceIndex) ? 'selected' : '';
            voiceOptions += `<option value="${index}" ${selected} style="background: #111827; color: #fff;">${v.name} (${v.lang})</option>`;
        });

        // Common languages
        const langs = [
            { code: 'es-ES', name: 'Español' },
            { code: 'en-US', name: 'Inglés (US)' },
            { code: 'fr-FR', name: 'Francés' },
            { code: 'pt-BR', name: 'Portugués' },
            { code: 'de-DE', name: 'Alemán' },
            { code: 'it-IT', name: 'Italiano' },
            { code: 'ja-JP', name: 'Japonés' },
            { code: 'zh-CN', name: 'Chino Mandarín' }
        ];
        
        let langOptions = '';
        langs.forEach(l => {
            const selected = l.code === this.language ? 'selected' : '';
            langOptions += `<option value="${l.code}" ${selected} style="background: #111827; color: #fff;">${l.name}</option>`;
        });

        const elevenVoices = [
            { id: 'pNInz6obpgDQGcFmaJgB', name: 'Adam (Voz Masculina Ejecutiva HD - Recomendada)' },
            { id: '21m00Tcm4TlvDq8ikWAM', name: 'Rachel (Voz Femenina Profesional HD)' },
            { id: 'ErXwobaYiN019PkySvjV', name: 'Antoni (Voz Masculina Cálida Agro HD)' },
            { id: 'AZnzlk1XvdvUeBnXmlld', name: 'Domi (Voz Femenina Dinámica HD)' },
            { id: 'onwK4e9ZLuTAKqWW03F9', name: 'Daniel (Voz Británica Autoritaria HD)' }
        ];
        const currentElevenId = localStorage.getItem('elevenlabs_voice_id') || ((typeof CONFIG !== 'undefined' && CONFIG.ELEVENLABS_VOICE_ID) ? CONFIG.ELEVENLABS_VOICE_ID : 'pNInz6obpgDQGcFmaJgB');
        let elevenOptions = '';
        elevenVoices.forEach(ev => {
            const selected = ev.id === currentElevenId ? 'selected' : '';
            elevenOptions += `<option value="${ev.id}" ${selected} style="background: #111827; color: #fff;">${ev.name}</option>`;
        });

        const isElevenMaintenance = (typeof CONFIG !== 'undefined' && CONFIG.ELEVENLABS_MAINTENANCE === true);
        const currentEngine = isElevenMaintenance ? 'browser' : (localStorage.getItem('jarvis_voice_engine') || 'browser');

        Swal.fire({
            title: '<div class="d-flex align-items-center justify-content-center gap-2 mb-1" style="color:#38bdf8; font-weight:800; font-size:1.3rem;"><i class="bi bi-cpu-fill"></i> Jarvis AI & Voz</div>',
            html: `
                <div class="text-center mb-4">
                    <p class="text-muted small mb-3">Personaliza la síntesis de voz y el idioma de tu asistente inteligente.</p>
                    
                    <!-- Pastillas / Tabs interactivas estilo iOS -->
                    <div class="d-flex justify-content-center gap-2 p-1 rounded-pill" style="background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.1);">
                        <div id="btn-engine-eleven" class="btn px-3 py-2 rounded-pill fw-bold small d-flex align-items-center justify-content-center gap-2 ${currentEngine === 'elevenlabs' ? 'btn-info text-dark shadow' : 'text-white-50'}" style="transition: all 0.3s; cursor: pointer; flex: 1;" onclick="document.getElementById('panel-eleven').style.display='block'; document.getElementById('panel-browser').style.display='none'; document.getElementById('btn-engine-eleven').classList.add('btn-warning','text-dark'); document.getElementById('btn-engine-browser').classList.remove('btn-info','text-dark','shadow'); document.getElementById('btn-engine-browser').classList.add('text-white');">
                            <i class="bi bi-wrench-adjustable-circle"></i> ElevenLabs AI <span class="badge bg-warning text-dark" style="font-size: 9px;">Mantenimiento</span>
                        </div>
                        <div id="btn-engine-browser" class="btn px-3 py-2 rounded-pill fw-bold small d-flex align-items-center justify-content-center gap-2 ${currentEngine === 'browser' ? 'btn-info text-dark shadow' : 'text-white'}" style="transition: all 0.3s; cursor: pointer; flex: 1;" onclick="document.getElementById('jarvis-engine-val').value='browser'; document.getElementById('btn-engine-browser').className='btn px-3 py-2 rounded-pill fw-bold small d-flex align-items-center justify-content-center gap-2 btn-info text-dark shadow'; document.getElementById('btn-engine-eleven').className='btn px-3 py-2 rounded-pill fw-bold small d-flex align-items-center justify-content-center gap-2 text-white-50'; document.getElementById('panel-browser').style.display='block'; document.getElementById('panel-eleven').style.display='none';">
                            <i class="bi bi-laptop"></i> Navegador (Activo)
                        </div>
                    </div>
                    <input type="hidden" id="jarvis-engine-val" value="${currentEngine}">
                </div>

                <!-- Panel de ElevenLabs (En Mantenimiento) -->
                <div id="panel-eleven" class="text-start mb-4 p-3 rounded-4 border border-warning border-opacity-50 shadow-sm" style="display: ${isElevenMaintenance ? 'block' : (currentEngine === 'elevenlabs' ? 'block' : 'none')}; background: rgba(245, 158, 11, 0.10);">
                    <div class="d-flex align-items-center justify-content-between mb-2">
                        <label class="fw-bold small text-warning m-0"><i class="bi bi-exclamation-triangle-fill me-1"></i> ElevenLabs AI — En Mantenimiento</label>
                        <span class="badge bg-warning text-dark rounded-pill">Hasta nuevo aviso</span>
                    </div>
                    <p class="small text-white-50 mb-2" style="line-height: 1.45;">
                        Estamos en mantenimiento hasta nuevo aviso en el módulo de voz neural <strong>ElevenLabs AI</strong> para mejorar su estabilidad. Mientras tanto, Jarvis utiliza automáticamente el motor de voz nativo del navegador sin errores ni interrupciones.
                    </p>
                    <select id="jarvis-eleven-config" class="form-select border-0 shadow-sm text-white-50" disabled style="background: rgba(0,0,0,0.35); border-radius: 12px; padding: 10px 14px; opacity: 0.65; cursor: not-allowed;">
                        ${elevenOptions}
                    </select>
                </div>

                <!-- Panel del Navegador -->
                <div id="panel-browser" class="text-start mb-4 p-3 rounded-4 border border-info border-opacity-40 shadow-sm" style="display: block; background: rgba(14, 165, 233, 0.08);">
                    <label class="fw-bold small text-info d-block mb-2"><i class="bi bi-volume-up-fill me-1"></i> Voz Local del Sistema (WebSpeech - Activo)</label>
                    <select id="jarvis-voice-config" class="form-select border-0 shadow-sm text-white" style="background: rgba(0,0,0,0.4); border-radius: 12px; padding: 12px 16px;">
                        ${voiceOptions}
                    </select>
                    <div class="mt-2 text-info small opacity-75 d-flex align-items-center gap-1"><i class="bi bi-lightning-charge"></i> 0 latencia, 100% operativo y sin conexión.</div>
                </div>

                <!-- Panel de Idioma -->
                <div class="text-start mb-3 p-3 rounded-4" style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.1);">
                    <label class="fw-bold small text-light d-block mb-2"><i class="bi bi-globe me-1"></i> Idioma del Reconocimiento</label>
                    <select id="jarvis-lang-config" class="form-select border-0 shadow-sm text-white" style="background: rgba(0,0,0,0.4); border-radius: 12px; padding: 12px 16px;">
                        ${langOptions}
                    </select>
                </div>

                <!-- Panel API Key OpenRouter compartida -->
                <div class="text-start mb-1 p-3 rounded-4" style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.1);">
                    <label class="fw-bold small text-light d-block mb-2"><i class="bi bi-key me-1 text-info"></i> API Key OpenRouter (Opcional)</label>
                    <input type="password" id="jarvis-openrouter-key" class="form-control border-0 shadow-sm text-white" value="${localStorage.getItem('agrosmart_custom_openrouter_key') || ''}" placeholder="sk-or-v1-... (usa motor local si está vacío)" style="background: rgba(0,0,0,0.4); border-radius: 12px; padding: 10px 14px;">
                </div>
            `,
            background: 'rgba(10, 15, 25, 0.96)',
            color: '#fff',
            showCancelButton: true,
            confirmButtonText: '<i class="bi bi-check-lg me-1"></i> Guardar Ajustes',
            cancelButtonText: 'Cerrar',
            confirmButtonColor: '#0ea5e9',
            cancelButtonColor: '#334155',
            customClass: {
                popup: 'border border-info border-opacity-50 rounded-4 shadow-lg'
            },
            preConfirm: () => {
                return {
                    engine: document.getElementById('jarvis-engine-val').value,
                    elevenId: document.getElementById('jarvis-eleven-config').value,
                    lang: document.getElementById('jarvis-lang-config').value,
                    voiceIdx: document.getElementById('jarvis-voice-config').value,
                    openrouterKey: (document.getElementById('jarvis-openrouter-key')?.value || '').trim()
                }
            }
        }).then((result) => {
            if (result.isConfirmed && result.value) {
                if (result.value.openrouterKey !== undefined) {
                    if (result.value.openrouterKey) {
                        localStorage.setItem('agrosmart_custom_openrouter_key', result.value.openrouterKey);
                        this.openRouterKey = result.value.openrouterKey;
                    } else {
                        localStorage.removeItem('agrosmart_custom_openrouter_key');
                        this.openRouterKey = (typeof CONFIG !== 'undefined' && CONFIG.OPENROUTER_API_KEY) ? CONFIG.OPENROUTER_API_KEY : '';
                    }
                }
                if (result.value.engine) {
                    localStorage.setItem('jarvis_voice_engine', result.value.engine);
                }
                if (result.value.elevenId) {
                    localStorage.setItem('elevenlabs_voice_id', result.value.elevenId);
                }
                this.language = result.value.lang;
                this.voiceIndex = parseInt(result.value.voiceIdx, 10);
                
                const selectedVoiceObj = this.synthesis.getVoices()[this.voiceIndex];
                if (selectedVoiceObj) {
                    localStorage.setItem('jarvis_voice_name', selectedVoiceObj.name);
                }
                
                localStorage.setItem('jarvis_language', this.language);
                localStorage.setItem('jarvis_voice_index', this.voiceIndex);
                
                // Restart recognition to apply new language
                this.stop();
                setTimeout(() => this.start(), 500);
                
                const isMaint = (typeof CONFIG !== 'undefined' && CONFIG.ELEVENLABS_MAINTENANCE === true);
                const msg = (!isMaint && result.value.engine === 'elevenlabs')
                    ? "Ajustes aplicados. Motor ElevenLabs en línea."
                    : "Ajustes aplicados. Motor de voz local en línea.";
                this.speak(msg);
            }
        });
    }
}

// Inicialización de Jarvis protegida
window.initJarvis = async function() {
    // Si ya existe, no inicializar dos veces
    if (window.JarvisInstance) return;

    // Verificar permisos del Plan Esmeralda
    const user = typeof AuthObj !== 'undefined' ? await AuthObj.getCurrentUser() : null;
    if (!user) return; // Solo usuarios logueados

    let isEsmeralda = false;
    if (user.role === 'global_owner' || String(user.plan || '').toLowerCase() === 'esmeralda') {
        isEsmeralda = true;
    } else {
        try {
            const countries = await window.DB.getCountries();
            const country = countries.find(c => String(c.id) === String(user.country_id));
            const plan = country ? (country.plan || 'none').toLowerCase() : 'none';
            if (plan === 'esmeralda') {
                isEsmeralda = true;
            }
        } catch(e) {}
    }

    const isTestingLocally = window.location.protocol === 'file:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    
    if (isEsmeralda || isTestingLocally) {
        window.JarvisInstance = new JarvisCore();
        window.JarvisInstance.fetchUserName();
        window.JarvisInstance.start();
    }
};

// Sistema Global de Alertas Autónomas por Voz (Conectado a Sensores, Mapa e IoT)
window.triggerAgroVoiceAlert = function(title, message, severity = 'warning') {
    // 1. Mostrar Notificación Visual Impactante en Pantalla
    if (typeof Swal !== 'undefined') {
        Swal.fire({
            toast: true,
            position: 'top-end',
            icon: severity === 'danger' ? 'error' : severity,
            title: title,
            text: message,
            showConfirmButton: false,
            timer: 8000,
            timerProgressBar: true,
            background: severity === 'danger' ? '#450a0a' : '#172554',
            color: '#fff'
        });
    }

    // 2. Despertar a Jarvis y reproducir la Alerta por Voz Humana (ElevenLabs)
    if (window.JarvisInstance) {
        window.JarvisInstance.setAwakeState(true);
        window.JarvisInstance.updateWidgetState('speaking');
        const alertSpeech = `Atención. ${title}: ${message}`;
        window.JarvisInstance.speak(alertSpeech, true);
    }
};
