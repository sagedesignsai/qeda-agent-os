#!/usr/bin/env python3
"""Copy Motion sources into systems/motion and rewrite package-safe imports."""

from __future__ import annotations

import os
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SYS = ROOT / "systems/motion/src"

COPIES = [
    ("src/lib/motion", "lib/motion"),
    ("src/lib/timeline", "lib/timeline"),
    ("src/lib/blender-preview.ts", "lib/blender-preview.ts"),
    ("src/lib/builder/model-package.ts", "lib/builder/model-package.ts"),
    ("src/components/motion", "renderer/components/motion"),
    ("src/components/model-builder", "renderer/components/model-builder"),
    ("src/components/timeline", "renderer/components/timeline"),
    ("src/hooks/use-motion-assets.ts", "renderer/hooks/use-motion-assets.ts"),
    ("src/hooks/use-motion-context-menu.ts", "renderer/hooks/use-motion-context-menu.ts"),
    ("src/hooks/use-motion-copilot.ts", "renderer/hooks/use-motion-copilot.ts"),
    ("src/hooks/use-motion-export.ts", "renderer/hooks/use-motion-export.ts"),
    ("src/hooks/use-motion-local-library.ts", "renderer/hooks/use-motion-local-library.ts"),
    ("src/hooks/use-motion-project.ts", "renderer/hooks/use-motion-project.ts"),
    ("src/hooks/use-motion-remote-assets.ts", "renderer/hooks/use-motion-remote-assets.ts"),
    ("src/hooks/use-motion-scene-search.ts", "renderer/hooks/use-motion-scene-search.ts"),
    ("src/hooks/use-motion-store.ts", "renderer/hooks/use-motion-store.ts"),
    ("src/hooks/use-model-builder.ts", "renderer/hooks/use-model-builder.ts"),
    ("src/hooks/use-builder-live.ts", "renderer/hooks/use-builder-live.ts"),
    ("src/renderer/pages/Motion.tsx", "renderer/pages/Motion.tsx"),
    ("src/renderer/pages/MotionBrowser.tsx", "renderer/pages/MotionBrowser.tsx"),
    ("src/main/motion", "main/motion"),
    ("src/main/blender", "main/blender"),
    ("src/main/builder/modes", "main/builder/modes"),
    ("src/main/builder/reference-critic.ts", "main/builder/reference-critic.ts"),
    ("src/main/builder-references-store.ts", "main/builder-references-store.ts"),
    ("src/main/ai/motion-copilot-agent.ts", "main/ai/motion-copilot-agent.ts"),
    ("src/main/ai/motion-capability.ts", "main/ai/motion-capability.ts"),
    ("src/main/ai/model-builder-agent.ts", "main/ai/model-builder-agent.ts"),
    ("src/main/ai/blender-specialist-agent.ts", "main/ai/blender-specialist-agent.ts"),
    ("src/main/tools/motion.ts", "main/tools/motion.ts"),
    ("src/main/tools/motion-assets.ts", "main/tools/motion-assets.ts"),
    ("src/main/tools/motion-capability-tool.ts", "main/tools/motion-capability-tool.ts"),
    ("src/main/tools/motion-inspect-tool.ts", "main/tools/motion-inspect-tool.ts"),
    ("src/main/tools/motion-recipe-tool.ts", "main/tools/motion-recipe-tool.ts"),
    ("src/main/tools/motion-verify-tool.ts", "main/tools/motion-verify-tool.ts"),
    ("src/main/tools/worldbuilder.ts", "main/tools/worldbuilder.ts"),
    ("src/main/tools/blender.ts", "main/tools/blender.ts"),
    ("src/main/tools/builder-architect.ts", "main/tools/builder-architect.ts"),
    ("src/main/tools/builder-live.ts", "main/tools/builder-live.ts"),
    ("src/main/tools/builder-package.ts", "main/tools/builder-package.ts"),
    ("src/main/tools/model-builder-subagent.ts", "main/tools/model-builder-subagent.ts"),
    ("src/main/tools/policies/motion.ts", "main/tools/policies/motion.ts"),
    ("src/main/tools/policies/model-builder.ts", "main/tools/policies/model-builder.ts"),
    ("src/main/ipc/handlers/motion-projects.ts", "main/ipc/handlers/motion-projects.ts"),
    ("src/main/ipc/handlers/motion-export.ts", "main/ipc/handlers/motion-export.ts"),
    ("src/main/ipc/handlers/motion-copilot.ts", "main/ipc/handlers/motion-copilot.ts"),
    ("src/main/ipc/handlers/motion-worldbuilder.ts", "main/ipc/handlers/motion-worldbuilder.ts"),
    ("src/main/ipc/handlers/model-builder.ts", "main/ipc/handlers/model-builder.ts"),
    ("src/main/ipc/handlers/builder-live.ts", "main/ipc/handlers/builder-live.ts"),
    ("src/main/ipc/handlers/builder-references.ts", "main/ipc/handlers/builder-references.ts"),
    ("src/assets/fonts/LiberationSans-Bold.typeface.json", "assets/fonts/LiberationSans-Bold.typeface.json"),
]


def copy_tree() -> None:
    if SYS.exists():
        shutil.rmtree(SYS)
    SYS.mkdir(parents=True)
    for src, dest in COPIES:
        source = ROOT / src
        target = SYS / dest
        target.parent.mkdir(parents=True, exist_ok=True)
        if source.is_dir():
            shutil.copytree(source, target)
        else:
            shutil.copy2(source, target)


def rel_to(from_file: Path, to_file: Path) -> str:
    rel = os.path.relpath(to_file, from_file.parent).replace("\\", "/")
    if not rel.startswith("."):
        rel = "./" + rel
    if rel.endswith(".ts") or rel.endswith(".tsx"):
        rel = rel.rsplit(".", 1)[0]
    return rel


def rewrite_alias(text: str, file: Path) -> str:
    def sub_alias(match: re.Match[str]) -> str:
        quote = match.group(1)
        spec = match.group(2)
        mapped = map_alias(spec, file)
        return f"from {quote}{mapped}{quote}"

    text = re.sub(r"""from (['"])@/([^'"]+)\1""", sub_alias, text)
    text = re.sub(
        r"""from (['"])\./use-agent-chat\1""",
        r"from '@qeda/copilot-ui'",
        text,
    )
    text = re.sub(
        r"""from (['"])\./use-ipc\1""",
        r"from '@qeda/copilot-ui'",
        text,
    )
    text = re.sub(
        r"""from (['"])\./use-agent-plan\1""",
        r"from '@qeda/copilot-ui'",
        text,
    )
    return text


def map_alias(spec: str, file: Path) -> str:
    if spec.startswith("components/ui/"):
        return "@qeda/ui/" + spec.split("/", 2)[2]
    if spec.startswith("components/ai-elements/"):
        return "@qeda/ui/ai-elements/" + spec.split("/", 2)[2]
    if spec in {"components/plan/PlanPanel", "components/PageHeader"}:
        return "@qeda/ui"
    if spec == "components/copilot/CopilotTokenBadge":
        return "@qeda/copilot-ui"
    if spec == "lib/utils":
        return "@qeda/ui/utils"
    if spec in {"lib/agent-plan", "main/ipc/channels"}:
        return "@qeda/ipc-contracts"
    if spec in {
        "hooks/use-ipc",
        "hooks/use-agent-chat",
        "hooks/use-agent-plan",
    }:
        return "@qeda/copilot-ui"
    if spec in {
        "lib/builder/modes",
        "lib/builder/live",
        "lib/builder/references",
        "lib/motion/types",
        "lib/motion/sequence",
        "lib/motion/transitions",
        "lib/motion/showcase-program",
        "lib/motion/worldbuilder/types",
    }:
        # Keep Motion runtime types local when the file lives in the system.
        if spec.startswith("lib/motion/") and spec != "lib/motion/worldbuilder/types":
            target = SYS / spec
            if not target.suffix:
                for ext in (".ts", ".tsx"):
                    if (SYS / f"{spec}{ext}").exists():
                        target = SYS / f"{spec}{ext}"
                        break
            return rel_to(file, target)
        if spec == "lib/motion/worldbuilder/types":
            return "@qeda/ipc-contracts"
        return "@qeda/ipc-contracts"
    if spec == "components/chat/MessageList":
        return rel_to(file, SYS / "renderer/host.ts")
    if spec.startswith("assets/"):
        return rel_to(file, SYS / spec)
    # Remaining @/ paths that moved with Motion.
    local_prefixes = (
        "lib/motion/",
        "lib/timeline/",
        "lib/builder/model-package",
        "lib/blender-preview",
        "components/motion/",
        "components/model-builder/",
        "components/timeline/",
        "hooks/use-motion-",
        "hooks/use-model-builder",
        "hooks/use-builder-live",
        "hooks/use-motion-context-menu",
    )
    if spec.startswith(local_prefixes) or spec in {
        "lib/builder/model-package",
        "lib/blender-preview",
        "hooks/use-model-builder",
        "hooks/use-builder-live",
        "hooks/use-motion-context-menu",
    }:
        mapped = spec
        if spec.startswith("components/"):
            mapped = "renderer/" + spec
        elif spec.startswith("hooks/"):
            mapped = "renderer/" + spec
        target = SYS / mapped
        if not any((SYS / f"{mapped}{ext}").exists() for ext in ("", ".ts", ".tsx")):
            # directory index or exact file
            pass
        for candidate in (
            SYS / mapped,
            SYS / f"{mapped}.ts",
            SYS / f"{mapped}.tsx",
            SYS / mapped / "index.ts",
        ):
            if candidate.exists():
                return rel_to(file, candidate)
        return rel_to(file, SYS / f"{mapped}.ts")
    raise SystemExit(f"Unmapped alias @/{spec} in {file}")


HOST_IMPORT_REWRITES = [
    (r"""from ['"]electron['"]""", None),  # handled separately
]


def electron_runtime_path(file: Path) -> str:
    return rel_to(file, SYS / "main/runtime.ts")


def rewrite_main(text: str, file: Path) -> str:
    runtime = electron_runtime_path(file)
    text = re.sub(
        r"""import\s+type\s+\{([^}]+)\}\s+from\s+['"]electron['"]""",
        rf"import type {{\1}} from '{runtime}'",
        text,
    )
    text = re.sub(
        r"""import\s+\{([^}]+)\}\s+from\s+['"]electron['"]""",
        rf"import {{\1}} from '{runtime}'",
        text,
    )
    text = re.sub(
        r"""import\s+(\w+)\s+from\s+['"]electron['"]""",
        rf"import \1 from '{runtime}'",
        text,
    )

    host = rel_to(file, SYS / "main/host.ts")
    replacements = {
        r"""from ['"]\.\./db/client(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\.\./\.\./db/client(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\.\./ai/settings(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\.\./\.\./ai/settings(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\./settings(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\.\./ai/provider(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\.\./\.\./ai/provider(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\./provider(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\.\./ai/fallback(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\.\./\.\./ai/fallback(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\./fallback(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\.\./ai/messages(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\.\./\.\./ai/messages(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\.\./ai/project-context(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\.\./\.\./ai/project-context(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\.\./ai/usage-capture(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\.\./\.\./ai/usage-capture(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\.\./ai/skills(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\./skills(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\.\./ai/vector-graphic-agent(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\./vector-graphic-agent(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\.\./ai/project-brief-agent(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\./project-brief-agent(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\.\./ai/mcp/manager(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\./mcp/manager(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\.\./ai/vision-provider(?:['"]|\.js['"])""": f"from '{host}'",
        r"""from ['"]\./vision-provider(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\.\./ai/loop-guards(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\./loop-guards(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\.\./ai/tool-output-guard(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\./tool-output-guard(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\.\./ai/plan-manager(?:\.js)?['"]""": "from '@qeda/agent-core'",
        r"""from ['"]\./plan-manager(?:\.js)?['"]""": "from '@qeda/agent-core'",
        r"""from ['"]\.\./tools/plan(?:\.js)?['"]""": "from '@qeda/agent-core'",
        r"""from ['"]\.\./tools/capability(?:\.js)?['"]""": "from '@qeda/agent-core'",
        r"""from ['"]\./capability(?:\.js)?['"]""": "from '@qeda/agent-core'",
        r"""from ['"]\.\./tools/core(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\.\./util(?:\.js)?['"]""": f"from '{host}'",
        r"""from ['"]\.\./\.\./lib/agent-plan(?:\.js)?['"]""": "from '@qeda/ipc-contracts'",
        r"""from ['"]\.\./lib/builder/(?:modes|live|references)(?:\.js)?['"]""": "from '@qeda/ipc-contracts'",
        r"""from ['"]\.\./\.\./lib/builder/(?:modes|live|references)(?:\.js)?['"]""": "from '@qeda/ipc-contracts'",
        r"""from ['"]\.\./\.\./\.\./lib/builder/(?:modes|live|references)(?:\.js)?['"]""": "from '@qeda/ipc-contracts'",
        r"""from ['"]\.\./\.\./\.\./lib/agent-plan(?:\.js)?['"]""": "from '@qeda/ipc-contracts'",
    }
    for pattern, repl in replacements.items():
        text = re.sub(pattern, repl, text)

    # getDb is now provided by the host module.
    if "getDb" in text and "getMotionHost" not in text:
        if f"from '{host}'" in text:
            text = text.replace(
                f"from '{host}'",
                f"from '{host}'\nimport {{ getMotionHost }} from '{host}'",
                1,
            )
        else:
            text = f"import {{ getMotionHost }} from '{host}';\n" + text
        text = re.sub(r"\bgetDb\b", "getMotionHost().getDb", text)
        text = text.replace("getMotionHost().getMotionHost().getDb", "getMotionHost().getDb")

    # Host-backed settings/provider helpers.
    host_fns = [
        "getSettings",
        "resolveModel",
        "resolveModelChain",
        "prepareModelMessages",
        "captureUsage",
        "renderProjectContext",
        "resolveActiveProjectId",
        "isRetryableProviderError",
        "describeFallbackReason",
        "isOutputChunk",
        "createLoadSkillTool",
        "skillPrompt",
        "resolveVisionModel",
        "selectVisionModel",
        "createStallGuard",
        "withBoundedToolOutput",
        "resolveHtmlPath",
    ]
    if any(re.search(rf"\b{name}\b", text) for name in host_fns) or "coreAgentTools" in text or "mcpManager" in text:
        if "getMotionHost" not in text:
            text = f"import {{ getMotionHost }} from '{host}';\n" + text
        for name in host_fns:
            text = re.sub(rf"\b{name}\(", f"getMotionHost().{name}(", text)
        text = text.replace("coreAgentTools", "getMotionHost().coreAgentTools")
        text = text.replace("CORE_AGENT_GUIDE", "getMotionHost().CORE_AGENT_GUIDE")
        text = text.replace("VECTOR_GRAPHIC_GUIDE", "getMotionHost().VECTOR_GRAPHIC_GUIDE")
        text = text.replace("PROJECT_BRIEF_GUIDE", "getMotionHost().PROJECT_BRIEF_GUIDE")
        text = text.replace("mcpManager.", "getMotionHost().mcpManager.")
        text = text.replace("getMotionHost().getMotionHost()", "getMotionHost()")

    return text


def rewrite_file(file: Path) -> None:
    if file.suffix not in {".ts", ".tsx"}:
        return
    text = file.read_text()
    text = rewrite_alias(text, file)
    if "/main/" in str(file).replace("\\", "/"):
        text = rewrite_main(text, file)
    # MessageList host adapter
    text = text.replace(
        "import { MessageList } from '",
        "import { MessageList } from '",
    )
    if "MessageList" in text and "renderer/host" in text.replace("\\", "/"):
        pass
    file.write_text(text)


def main() -> None:
    copy_tree()
    # Restore worldbuilder types as a contracts re-export inside the system.
    types = SYS / "lib/motion/worldbuilder/types.ts"
    types.write_text(
        "/** Worldbuilder contracts live in @qeda/ipc-contracts. */\n"
        "export * from '@qeda/ipc-contracts';\n"
    )
    for file in SYS.rglob("*"):
        if file.is_file():
            rewrite_file(file)
    print(f"extracted Motion into {SYS}")


if __name__ == "__main__":
    main()
