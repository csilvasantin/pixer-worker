import test from 'node:test';
import assert from 'node:assert/strict';
import {imageEditConfig} from '../src/image-edit-config.mjs';

test('sin proporción ni tamaño no se envía configuración (como antes)', () => {
  assert.deepEqual(imageEditConfig({}, 'gemini-2.5-flash-image'), {});
  assert.deepEqual(imageEditConfig({aspect_ratio: '7:3', image_size: '8K'}, 'gemini-3-pro-image-preview'), {});
});
test('la proporción se mantiene igual que antes en todos los modelos', () => {
  assert.deepEqual(imageEditConfig({aspect_ratio: '16:9'}, 'gemini-2.5-flash-image'),
    {generationConfig: {responseModalities: ['TEXT', 'IMAGE'], imageConfig: {aspectRatio: '16:9'}}});
});
test('el tamaño solo llega a Gemini 3 Pro Image', () => {
  assert.deepEqual(imageEditConfig({aspect_ratio: '9:16', image_size: '2K'}, 'gemini-3-pro-image-preview').generationConfig.imageConfig,
    {aspectRatio: '9:16', imageSize: '2K'});
  assert.deepEqual(imageEditConfig({aspect_ratio: '9:16', image_size: '2K'}, 'gemini-2.5-flash-image').generationConfig.imageConfig,
    {aspectRatio: '9:16'});
});
