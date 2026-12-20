/** Au-delà de cette part de la hauteur visible, un en-tête collant masque la page (texte agrandi, écran très bas) : il est alors laissé dans le flux. */
export const HEADER_MAX_SHARE = 0.4;

export const headerTooTall = (headerHeight: number, viewportHeight: number): boolean => headerHeight > viewportHeight * HEADER_MAX_SHARE;
