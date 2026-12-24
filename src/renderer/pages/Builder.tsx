/**
 * Compatibility shim — Builder page lives in @qeda/system-builder.
 * Tracked in docs/MONOREPO_MIGRATION.md (Phase 4).
 */
import { BuilderPage } from '@qeda/system-builder/renderer';
import { useProjectScope } from '@/hooks/use-project-scope';

export default function Builder() {
  const { projectName, activeProject, withScope } = useProjectScope();
  return (
    <BuilderPage
      projectName={projectName}
      activeProject={activeProject}
      withScope={withScope}
    />
  );
}
