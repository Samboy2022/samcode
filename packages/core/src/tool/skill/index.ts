/**
 * `skill` tool ([S08] §2, [S12] §5, [S04] S11.4):
 * Loads the full `SKILL.md` instructions for a discovered skill on demand so only names and
 * descriptions occupy the system prompt until a skill is actually needed.
 */
import { z } from 'zod';
import type { SkillRegistry } from '../../skills/index.js';
import { defineTool, type ToolDef } from '../types.js';

export function createSkillTool(skills: SkillRegistry): ToolDef {
  return defineTool({
    name: 'skill',
    description:
      'Load the full instructions of an available skill by name. Only call this when a listed skill is relevant to the current task.',
    category: 'read',
    readOnly: true,
    input: z.object({
      name: z.string().min(1).describe('The exact name of the skill to load.'),
    }),
    permissionKey: (input) => ({ tool: 'read', value: `skill:${input.name}` }),
    render: (input) => ({ keyArg: input.name }),
    execute: async (input) => {
      const loaded = skills.loadContent(input.name);
      if (!loaded) {
        const available = skills
          .list()
          .map((s) => s.name)
          .join(', ');
        return {
          output: `Unknown skill "${input.name}".${available ? ` Available skills: ${available}.` : ' No skills installed.'}`,
          isError: true,
        };
      }
      return {
        output: `# Skill: ${loaded.skill.name}\nDirectory: ${loaded.skill.dir}\n\n${loaded.content}`,
      };
    },
  });
}
