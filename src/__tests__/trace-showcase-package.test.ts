import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createBlankTraceProject } from '@/lib/trace/defaults';
import { bundleTraceProjectMedia } from '@/main/trace/showcase-package';

describe('Trace media packaging for Showcase', () => {
  it('inlines local images once and reports linked dependencies without mutating Trace', async () => {
    const projectDirectory = await mkdtemp(
      path.join(os.tmpdir(), 'trace-showcase-package-'),
    );
    try {
      await writeFile(path.join(projectDirectory, 'diagram.png'), Buffer.from([1, 2, 3]));
      const project = createBlankTraceProject('Media diagram', {
        id: 'trace-media',
      });
      project.elements.localImage = {
        id: 'localImage',
        name: 'Local image',
        type: 'image',
        visible: true,
        locked: false,
        attributes: {
          href: './diagram.png',
          width: 10,
          height: 10,
        },
        origin: { x: 0, y: 0 },
        tracks: [],
      };
      project.elements.duplicateImage = {
        ...project.elements.localImage,
        id: 'duplicateImage',
        name: 'Duplicate image',
      };
      project.elements.remoteImage = {
        ...project.elements.localImage,
        id: 'remoteImage',
        name: 'Remote image',
        attributes: {
          ...project.elements.localImage.attributes,
          href: 'https://assets.example.test/diagram.png',
        },
      };

      const result = await bundleTraceProjectMedia(project, projectDirectory);

      expect(result.bundledMediaCount).toBe(1);
      expect(result.unresolvedMedia).toEqual([
        'https://assets.example.test/diagram.png',
      ]);
      expect(result.project.elements.localImage.attributes.href).toMatch(
        /^data:image\/png;base64,/,
      );
      expect(result.project.elements.duplicateImage.attributes.href).toBe(
        result.project.elements.localImage.attributes.href,
      );
      expect(project.elements.localImage.attributes.href).toBe('./diagram.png');
    } finally {
      await rm(projectDirectory, { recursive: true, force: true });
    }
  });
});
