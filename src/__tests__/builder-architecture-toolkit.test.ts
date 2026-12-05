import {
  ARCHITECTURE_HELPERS_DOC,
  ARCHITECTURE_TOOLKIT_PY,
} from '@/main/blender/architecture/toolkit';

describe('architecture toolkit', () => {
  it('ships the helpers the Architect playbook references', () => {
    for (const name of [
      'wall_with_openings',
      'curtain_wall',
      'panel_grid',
      'slat_array',
      'angled_column',
      'canopy_sweep',
      'roof_shell',
      'sign_text',
      'reference_camera',
    ]) {
      expect(ARCHITECTURE_TOOLKIT_PY).toContain(`def ${name}(`);
      expect(ARCHITECTURE_HELPERS_DOC).toContain(name);
    }
  });

  it('keeps the reference camera out of export collections', () => {
    expect(ARCHITECTURE_TOOLKIT_PY).toContain('__BUILDER_REFERENCE__');
    expect(ARCHITECTURE_HELPERS_DOC).toContain('__BUILDER_REFERENCE__');
    expect(ARCHITECTURE_TOOLKIT_PY).toContain('QEDA_BUILD');
    expect(ARCHITECTURE_HELPERS_DOC).toContain('QEDA_BUILD');
  });
});