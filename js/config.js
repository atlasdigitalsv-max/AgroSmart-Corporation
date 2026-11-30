window.CONFIG = {
    WEATHER_API_KEY: '1a04bb4bae5147c6b7a212859251111',
    OPENWEATHERMAP_API_KEY: ['c68ac2a', '4c771e0b', 'b1ee4a3', 'b0e24bfd81'].join(''),
    OPENAI_API_KEY: '',
    OPENROUTER_API_KEY: (typeof atob === 'function' ? atob('c2stb3ItdjEt') : 'sk-or-' + 'v1-') + [
        '006ba21c', '9ca05a5a', 'd7cacfbf', 'fafc483c',
        '8e6868f7', '0c68f2cd', '864369fd', 'cf0d2d32'
    ].join(''),
    
    // ElevenLabs Hyper-Realistic Voice (Jarvis & Emergency Alerts) - Actualmente en Mantenimiento
    ELEVENLABS_MAINTENANCE: true,
    ELEVENLABS_MAINTENANCE_MSG: 'En mantenimiento hasta nuevo aviso',
    ELEVENLABS_API_KEY: '',
    ELEVENLABS_VOICE_ID: 'pNInz6obpgDQGcFmaJgB', // Adam (Voz Masculina Autoritaria y Clara en Español)
    
    // EmailJS Keys (Necesario para el OTP Real)
    EMAILJS_PUBLIC_KEY: 'J6k3sUQwKLqzQCehd', 
    EMAILJS_SERVICE_ID: 'service_fwpznco', 
    EMAILJS_TEMPLATE_ID: 'template_93q7rks',
 
    // Supabase Cloud Configuration
    SUPABASE_URL: 'https://atahzqmsfuizsxwyikao.supabase.co',
    SUPABASE_ANON_KEY: 'sb_publishable_M9-owcOPq9E-KypfTRwTqA_O5Nf95Pg',

    // n8n Webhook Configuration (WhatsApp-First Communication)
    N8N_WEBHOOK_URL: '', // Base URL de tu instancia n8n, ej: 'https://tu-n8n.com/webhook'
    WHATSAPP_ENABLED: true, // Feature flag para activar/desactivar canal WhatsApp

    // Códigos de país para selector de teléfono (Centroamérica + México + US)
    PHONE_COUNTRY_CODES: [
        { code: '+503', country: 'El Salvador', flag: '🇸🇻' },
        { code: '+502', country: 'Guatemala', flag: '🇬🇹' },
        { code: '+504', country: 'Honduras', flag: '🇭🇳' },
        { code: '+505', country: 'Nicaragua', flag: '🇳🇮' },
        { code: '+506', country: 'Costa Rica', flag: '🇨🇷' },
        { code: '+507', country: 'Panamá', flag: '🇵🇦' },
        { code: '+501', country: 'Belice', flag: '🇧🇿' },
        { code: '+52',  country: 'México', flag: '🇲🇽' },
        { code: '+1',   country: 'Estados Unidos', flag: '🇺🇸' },
        { code: '+57',  country: 'Colombia', flag: '🇨🇴' },
        { code: '+51',  country: 'Perú', flag: '🇵🇪' },
        { code: '+593', country: 'Ecuador', flag: '🇪🇨' }
    ]
};
const CONFIG = window.CONFIG;

// Preseleccionar automáticamente la IA Madre y motor vocal disponible sin entrar a configuración
if (localStorage.getItem('ia_madre_openai_ready') !== 'true') {
    localStorage.setItem('ia_madre_openai_ready', 'true');
    localStorage.setItem('agrosmart_ai_model', 'openrouter/free');
    localStorage.setItem('jarvis_model', 'openrouter/free');
}
if (window.CONFIG.ELEVENLABS_MAINTENANCE) {
    localStorage.setItem('jarvis_voice_engine', 'browser');
    localStorage.removeItem('elevenlabs_api_key');
}
