/** @format */

import {
  autocompletion,
  snippet,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import type { Extension } from '@codemirror/state';
import type { AssemblerConfig, InstructionConfig } from '@/shared/types/isa';
import { advanceRegisterNames, registerDescriptions } from '@/shared/utils/registers';
import { classifyLabels } from './assembly-navigation';
import { resolveCompletionSlot } from './operand-slots';

/** Directives the assembler understands (sections + data initializers). */
const DIRECTIVES = ['.data', '.text', '.word', '.half', '.byte'] as const;

/** Human-readable operand template (e.g. "rd, rs, rt") for a mnemonic's `info`. */
function operandTemplate(instruction: InstructionConfig): string {
  if (instruction.operands.length === 0) return 'no operands';
  return instruction.operands.map((operand) => operand[0]).join(', ');
}

/**
 * Snippet template applying a mnemonic with its operand slots as tab stops
 * — each placeholder's name is the ISA's operand field name, so completing
 * "add" yields `add rd, rs, rt` with every field selected in order.
 */
function mnemonicSnippet(instruction: InstructionConfig): string {
  const slots = instruction.operands.map((operand) => `\${${operand[0]}}`);
  return [instruction.mnemonic, slots.join(', ')].filter(Boolean).join(' ');
}

const registerOptions: Completion[] = advanceRegisterNames.map((name, index) => ({
  label: `$${name}`,
  type: 'variable',
  detail: registerDescriptions[index]?.label,
  info: registerDescriptions[index]?.description,
}));
for (let register = 0; register < 32; register++) {
  registerOptions.push({
    label: `$${register}`,
    type: 'variable',
    detail: registerDescriptions[register]?.label,
  });
}

/** Template completion for the `imm($reg)` effective-address form. */
const memoryFormOption: Completion = {
  label: 'offset(base)',
  type: 'snippet',
  detail: 'imm($reg) address form',
  apply: snippet('${offset}(${base})'),
};

const labelOption = (label: string): Completion => ({ label, type: 'label' });

/**
 * Kind-aware options for one operand slot: registers (with their role as
 * detail and documentation) at register slots; section-classified labels at
 * label slots (text labels for branches/jumps, data labels for memory
 * operands plus the `imm($reg)` form); nothing at raw-value slots — numbers
 * can't complete. Unknown mnemonics or slots past the operand list fall
 * back to the classic register + label set.
 */
function operandOptions(
  config: AssemblerConfig,
  mnemonic: string | null,
  slotIndex: number,
  source: string,
): Completion[] {
  if (mnemonic === null || mnemonic.startsWith('.')) return [];
  const labels = classifyLabels(source);
  const instruction = config.instruction_set_config.find(
    (candidate) => candidate.mnemonic.toLowerCase() === mnemonic,
  );
  switch (instruction?.operands[slotIndex]?.[1]) {
    case 'register':
      return registerOptions;
    case 'label_absolute':
    case 'label_relative':
      return labels.text.map(labelOption);
    case 'memory_address':
      return [memoryFormOption, ...labels.data.map(labelOption)];
    case 'raw_value':
      return [];
    default:
      return [
        ...registerOptions,
        ...labels.text.map(labelOption),
        ...labels.data.map(labelOption),
      ];
  }
}

/**
 * ISA-driven autocomplete (task -0): mnemonics (with an operand template,
 * description and snippet application) and directives at statement
 * positions; kind-aware per-slot options at operand positions. Registered
 * as an `override` source — the only autocompletion instance in the editor
 * (see `useCodeMirror`'s base list).
 */
export function assemblyCompletions(config: AssemblerConfig): Extension {
  const mnemonicOptions: Completion[] = config.instruction_set_config.map((instruction) => {
    const option: Completion = {
      label: instruction.mnemonic,
      type: 'keyword',
      detail: operandTemplate(instruction),
      info: instruction.description,
    };
    if (instruction.operands.length > 0) {
      option.apply = snippet(mnemonicSnippet(instruction));
    }
    return option;
  });
  const directiveOptions: Completion[] = DIRECTIVES.map((directive) => ({
    label: directive,
    type: 'keyword',
  }));

  const source = (context: CompletionContext): CompletionResult | null => {
    const word = context.matchBefore(/[\w.$]+/);
    if (word === null && !context.explicit) return null;

    const line = context.state.doc.lineAt(context.pos);
    const slot = resolveCompletionSlot(line.text, context.pos - line.from);
    if (slot.kind === 'comment') return null;

    if (slot.kind === 'statement') {
      return {
        from: word ? word.from : context.pos,
        options: [...mnemonicOptions, ...directiveOptions],
        validFor: /^[\w.]*$/,
      };
    }

    const options = operandOptions(config, slot.mnemonic, slot.slotIndex, context.state.doc.toString());
    if (options.length === 0) return null;
    return {
      from: word ? word.from : context.pos,
      options,
      validFor: /^[\w$]*$/,
    };
  };

  return autocompletion({ override: [source], activateOnTyping: true });
}
