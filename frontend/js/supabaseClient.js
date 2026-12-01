// frontend/js/supabaseClient.js
// Crea el cliente de Supabase usando las credenciales de config.js.
// config.js NO se sube al repositorio (está en .gitignore).
// Se usa config.example.js como plantilla.

import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

// La sesión se guarda en sessionStorage y no en localStorage: dura mientras la
// pestaña esté abierta. Al cerrar la pestaña o el navegador (o abrir la página
// de nuevo, por ejemplo con Live Server) hay que volver a iniciar sesión.
//
// Se borran las sesiones que quedaron en localStorage de versiones anteriores
// (claves sb-<proyecto>-auth-token), para que no sigan abiertas.
try {
    for (const clave of Object.keys(window.localStorage)) {
        if (/^sb-.*-auth-token/.test(clave)) window.localStorage.removeItem(clave);
    }
} catch (error) {
    console.error('No se pudo limpiar la sesión guardada:', error);
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
        storage: window.sessionStorage,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
    }
});
