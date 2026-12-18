// generationConfig de /image/edit: proporción (todos los modelos de imagen de Gemini) y tamaño 1K/2K/4K
// (solo Gemini 3 Pro Image; los demás lo ignoran o lo rechazan). Sin ninguno de los dos, no se envía nada
// y el modelo decide, como antes. El Creativo del Adaptador de admira.studio pide BEST a 2K (18-dic-2026).
export const RATIOS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];
export const TAMANOS = ['1K', '2K', '4K'];
export function imageEditConfig(b, model) {
  const imageConfig = {};
  if (RATIOS.includes(b?.aspect_ratio)) imageConfig.aspectRatio = b.aspect_ratio;
  if (TAMANOS.includes(b?.image_size) && /^gemini-3-pro-image/.test(String(model))) imageConfig.imageSize = b.image_size;
  return Object.keys(imageConfig).length ? {generationConfig: {responseModalities: ['TEXT', 'IMAGE'], imageConfig}} : {};
}
