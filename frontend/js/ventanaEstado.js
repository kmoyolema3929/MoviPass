// frontend/js/ventanaEstado.js
// Ventana para confirmar «Suspender» o «Activar» (cambio 12). La usan el
// panel del superadministrador (usuarios y cooperativas), «Cooperativas» y
// «Mi personal». Se arma una sola vez y no necesita HTML en la página.
// «Suspender» pide el motivo (reglasSuspension.js); «Activar», solo confirmar.

import { MOTIVO_MAX, errorMotivo, limpiarMotivo } from './reglasSuspension.js';
import { mensajeErrorBase } from './erroresBase.js';

let partes = null;

function el(etiqueta, clase = '', texto) {
    const e = document.createElement(etiqueta);
    if (clase) e.className = clase;
    if (texto !== undefined) e.textContent = texto;
    return e;
}

function armar() {
    if (partes) return partes;

    const raiz = el('div', 'modal fade');
    raiz.id = 'modalEstadoCuenta';
    raiz.tabIndex = -1;
    raiz.setAttribute('aria-labelledby', 'tituloEstadoCuenta');
    raiz.setAttribute('aria-hidden', 'true');

    const dialogo = el('div', 'modal-dialog modal-dialog-centered');
    const form = el('form', 'modal-content');
    form.noValidate = true;

    const cabecera = el('div', 'modal-header');
    const titulo = el('h2', 'modal-title fs-5');
    titulo.id = 'tituloEstadoCuenta';
    const cerrar = el('button', 'btn-close');
    cerrar.type = 'button';
    cerrar.dataset.bsDismiss = 'modal';
    cerrar.setAttribute('aria-label', 'Cerrar');
    cabecera.append(titulo, cerrar);

    const cuerpo = el('div', 'modal-body');
    const datos = el('dl', 'row small mb-3');
    const avisos = el('div');
    const grupoMotivo = el('div', 'mb-1');
    const etiqueta = el('label', 'form-label', 'Motivo *');
    etiqueta.htmlFor = 'motivoEstadoCuenta';
    const motivo = el('textarea', 'form-control');
    motivo.id = 'motivoEstadoCuenta';
    motivo.rows = 3;
    motivo.maxLength = MOTIVO_MAX;
    motivo.required = true;
    motivo.setAttribute('aria-describedby', 'ayudaMotivoEstado errorMotivoEstado');
    const ayuda = el('div', 'form-text');
    ayuda.id = 'ayudaMotivoEstado';
    const errorCampo = el('div', 'invalid-feedback');
    errorCampo.id = 'errorMotivoEstado';
    grupoMotivo.append(etiqueta, motivo, errorCampo, ayuda);
    const errorGeneral = el('div', 'alert alert-danger small mt-3 mb-0 d-none');
    errorGeneral.setAttribute('role', 'alert');
    cuerpo.append(datos, avisos, grupoMotivo, errorGeneral);

    const pie = el('div', 'modal-footer');
    const cancelar = el('button', 'btn btn-outline-secondary', 'Cancelar');
    cancelar.type = 'button';
    cancelar.dataset.bsDismiss = 'modal';
    const aceptar = el('button', 'btn');
    aceptar.type = 'submit';
    pie.append(cancelar, aceptar);

    form.append(cabecera, cuerpo, pie);
    dialogo.appendChild(form);
    raiz.appendChild(dialogo);
    document.body.appendChild(raiz);

    const contar = () => {
        ayuda.textContent = `De 5 a ${MOTIVO_MAX} caracteres. Llevas ${limpiarMotivo(motivo.value).length}.`;
    };
    motivo.addEventListener('input', () => {
        motivo.classList.remove('is-invalid');
        contar();
    });

    partes = { raiz, form, titulo, datos, avisos, grupoMotivo, motivo, ayuda, errorCampo, errorGeneral, aceptar, cancelar, cerrar, contar };
    return partes;
}

/**
 * Abre la ventana y espera a que se confirme o se cancele.
 * @param {object} opciones
 * @param {'suspender'|'activar'} opciones.accion
 * @param {string} opciones.titulo          Ej.: «Suspender cuenta».
 * @param {Array<[string, string]>} opciones.datos  Pares etiqueta-valor (nombre, rol, cooperativa...).
 * @param {string[]} [opciones.avisos]      Avisos en amarillo (sin gerente, viajes vendidos...).
 * @param {(motivo: string|null) => Promise<void>} opciones.alConfirmar
 *        Hace el cambio. Si lanza un error, se muestra en la ventana y no se cierra.
 * @param {string} [opciones.accionError]   Para el mensaje de error («suspender la cuenta»).
 * @returns {Promise<boolean>} true si se hizo el cambio.
 */
export function abrirVentanaEstado({ accion, titulo, datos = [], avisos = [], alConfirmar, accionError }) {
    const p = armar();
    const suspender = accion === 'suspender';
    const modal = bootstrap.Modal.getOrCreateInstance(p.raiz);

    p.titulo.textContent = titulo;
    p.datos.replaceChildren(...datos.flatMap(([etiqueta, valor]) =>
        [el('dt', 'col-4 text-muted fw-normal', etiqueta), el('dd', 'col-8 mb-1 text-break', valor || '—')]));
    p.avisos.replaceChildren(...avisos.filter(Boolean).map(texto => el('div', 'alert alert-warning small py-2', texto)));
    p.grupoMotivo.classList.toggle('d-none', !suspender);
    p.motivo.value = '';
    p.motivo.classList.remove('is-invalid');
    p.contar();
    p.errorGeneral.classList.add('d-none');
    p.aceptar.className = `btn ${suspender ? 'btn-warning' : 'btn-success'}`;
    p.aceptar.textContent = suspender ? 'Suspender' : 'Activar';
    p.aceptar.disabled = false;

    return new Promise(resolver => {
        let hecho = false;
        let trabajando = false;

        const enviar = async evento => {
            evento.preventDefault();
            if (trabajando) return;

            let motivo = null;
            if (suspender) {
                const error = errorMotivo(p.motivo.value);
                if (error) {
                    p.errorCampo.textContent = error;
                    p.motivo.classList.add('is-invalid');
                    p.motivo.focus();
                    return;
                }
                motivo = limpiarMotivo(p.motivo.value);
            }

            trabajando = true;
            p.errorGeneral.classList.add('d-none');
            for (const b of [p.aceptar, p.cancelar, p.cerrar]) b.disabled = true;
            p.aceptar.textContent = suspender ? 'Suspendiendo...' : 'Activando...';
            try {
                await alConfirmar(motivo);
                hecho = true;
                trabajando = false; // si no, impedirCierre detiene este hide()
                modal.hide();
            } catch (error) {
                console.error(`No se pudo ${accion}:`, error);
                p.errorGeneral.textContent = mensajeErrorBase(error, accionError ?? `${accion} la cuenta`);
                p.errorGeneral.classList.remove('d-none');
            } finally {
                trabajando = false;
                for (const b of [p.aceptar, p.cancelar, p.cerrar]) b.disabled = false;
                p.aceptar.textContent = suspender ? 'Suspender' : 'Activar';
            }
        };

        // Mientras se guarda no se cierra con Esc ni con clic fuera.
        const impedirCierre = evento => { if (trabajando) evento.preventDefault(); };

        const alCerrar = () => {
            p.form.removeEventListener('submit', enviar);
            p.raiz.removeEventListener('hide.bs.modal', impedirCierre);
            resolver(hecho);
        };

        p.form.addEventListener('submit', enviar);
        p.raiz.addEventListener('hide.bs.modal', impedirCierre);
        p.raiz.addEventListener('hidden.bs.modal', alCerrar, { once: true });
        p.raiz.addEventListener('shown.bs.modal', () => (suspender ? p.motivo : p.aceptar).focus(), { once: true });
        modal.show();
    });
}
