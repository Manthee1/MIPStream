/** @format */

import type {
  AssemblerFieldConfig,
  AssemblerConfig,
  InstructionOperandConfig,
  field_types,
} from "../shared/types/isa";

/** Legacy field "kind" vocabulary (pre-PDL) mapped onto PDL operand types. */
function toFieldType(value: unknown): field_types {
  if (value === "register") return "register";
  if (value === "label_absolute") return "label_absolute";
  if (value === "label_relative") return "label_relative";
  if (value === "memory_address") return "memory_address";
  if (value === "constant" || value === "immediate" || value === "address") return "raw_value";
  return "raw_value";
}

function normalizeRanges(ranges: unknown, bits: number, fallbackStart: number): [number, number][] {
  if (Array.isArray(ranges)) {
    const normalized = ranges
      .map((range) => {
        if (!Array.isArray(range) || range.length < 2) return null;
        const start = Number(range[0]);
        const end = Number(range[1]);
        if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
        return [Math.trunc(start), Math.trunc(end)] as [number, number];
      })
      .filter((range): range is [number, number] => !!range);
    if (normalized.length > 0) return normalized;
  }
  return [[fallbackStart, fallbackStart + Math.max(1, bits) - 1]];
}

/**
 * Effective operand interpretation for a migrated tuple: the explicit kind
 * when present, else the field's removed legacy `def_type` (task -3709),
 * else `raw_value`. The assembler used to fall back to `def_type` at encode
 * time — the migration bakes that fallback in so semantics survive the model
 * change and the property disappears from saved projects.
 */
function resolveOperandKind(
  fieldName: string,
  explicit: unknown,
  legacyKinds: Map<string, field_types>
): field_types {
  if (explicit !== undefined) return toFieldType(explicit);
  return legacyKinds.get(fieldName) ?? "raw_value";
}

/**
 * Migrates unknown/legacy ISA payloads into the shared AssemblerConfig shape.
 * Handles pre-range field definitions (`name` + `bits` + `type`), old
 * `instructions` arrays, and the removed field-level `def_type` (baked into
 * operand tuples lacking an explicit kind).
 */
export function normalizeAssemblerConfig(raw: unknown): AssemblerConfig {
  const source = (raw ?? {}) as Record<string, unknown>;
  const rawFields = Array.isArray(source.fields) ? source.fields : [];

  let bitCursor = 0;
  const fields: AssemblerFieldConfig[] = [];
  // Legacy per-field "kind" — captured only to bake into bare operand tuples.
  const legacyKinds = new Map<string, field_types>();
  rawFields.forEach((entry, index) => {
    const field = (entry ?? {}) as Record<string, unknown>;
    const name = String(field.field ?? field.name ?? `field${index + 1}`).trim() || `field${index + 1}`;
    const bitsValue = Number(field.bits);
    const bits = Number.isFinite(bitsValue) && bitsValue > 0 ? Math.trunc(bitsValue) : 1;
    const ranges = normalizeRanges(field.ranges, bits, bitCursor);
    bitCursor = Math.max(bitCursor + bits, ranges.reduce((max, [, end]) => Math.max(max, end + 1), bitCursor));

    legacyKinds.set(name, toFieldType(field.def_type ?? field.type));
    fields.push({ field: name, label: String(field.label ?? name), bits, ranges });
  });

  const rawTypes = Array.isArray(source.instruction_types) ? source.instruction_types : [];
  const instruction_types = rawTypes.map((entry, index) => {
    const type = (entry ?? {}) as Record<string, unknown>;
    const typeId = String(type.type ?? `T${index + 1}`).trim() || `T${index + 1}`;
    const typeFields = Array.isArray(type.fields) ? type.fields.map((x) => String(x)) : [];
    const defaultFieldValues =
      type.default_field_values && typeof type.default_field_values === "object"
        ? Object.fromEntries(
          Object.entries(type.default_field_values as Record<string, unknown>)
            .map(([key, value]) => [key, Number(value)])
            .filter(([, value]) => Number.isFinite(value))
        )
        : undefined;
    const defaultOperands = Array.isArray(type.default_operands)
      ? type.default_operands
        .map((operand) => (Array.isArray(operand) ? operand.slice(0, 3).map((x) => String(x)) : null))
        .filter((operand): operand is string[] => !!operand)
        .map((operand) => {
          const fieldName = String(operand[0]);
          return [
            fieldName,
            resolveOperandKind(fieldName, operand[1], legacyKinds),
            operand[2],
          ] as InstructionOperandConfig;
        })
      : undefined;

    return {
      type: typeId,
      description: String(type.description ?? ""),
      fields: typeFields,
      default_field_values: defaultFieldValues,
      default_operands: defaultOperands,
    };
  });

  const rawInstructions = Array.isArray(source.instruction_set_config)
    ? source.instruction_set_config
    : Array.isArray(source.instructions)
      ? source.instructions
      : [];
  const instruction_set_config = rawInstructions.map((entry, index) => {
    const instruction = (entry ?? {}) as Record<string, unknown>;
    const operands = Array.isArray(instruction.operands)
      ? instruction.operands
        .map((operand) => {
          if (Array.isArray(operand) && operand.length > 0) {
            const fieldName = String(operand[0]);
            return [
              fieldName,
              resolveOperandKind(fieldName, operand[1], legacyKinds),
              operand[2] === undefined ? undefined : String(operand[2]),
            ] as InstructionOperandConfig;
          }
          if (typeof operand === "string") {
            return [operand, resolveOperandKind(operand, undefined, legacyKinds)] as InstructionOperandConfig;
          }
          return null;
        })
        .filter((operand): operand is InstructionOperandConfig => !!operand)
      : [];
    const field_values =
      instruction.field_values && typeof instruction.field_values === "object"
        ? Object.fromEntries(
          Object.entries(instruction.field_values as Record<string, unknown>)
            .map(([key, value]) => [key, Number(value)])
            .filter(([, value]) => Number.isFinite(value))
        )
        : undefined;

    return {
      mnemonic: String(instruction.mnemonic ?? `op${index + 1}`),
      type: instruction.type === undefined ? undefined : String(instruction.type),
      description: instruction.description === undefined ? undefined : String(instruction.description),
      operands,
      field_values,
    };
  });

  return {
    format_name: source.format_name === undefined ? "Custom" : String(source.format_name),
    total_bits:
      source.total_bits === undefined || !Number.isFinite(Number(source.total_bits))
        ? 32
        : Math.max(1, Math.trunc(Number(source.total_bits))),
    fields,
    instruction_types,
    instruction_set_config,
  };
}

/** Canonical MIPS32 preset for the Architecture Settings ISA section. */
export const MIPS_ASSEMBLER_CONFIG: AssemblerConfig = {
  // Ranges are LSB-indexed and inclusive (real MIPS32 bit positions). Every
  // operand carries an explicit interpretation kind — the field-level
  // `def_type` fallback was removed with task -3709.
  fields: [
    { field: "opcode", label: "Operation Code", bits: 6, ranges: [[26, 31]] },
    { field: "rs", label: "Source Register", bits: 5, ranges: [[21, 25]] },
    { field: "rt", label: "Target Register", bits: 5, ranges: [[16, 20]] },
    { field: "rd", label: "Destination Register", bits: 5, ranges: [[11, 15]] },
    { field: "imm", label: "Immediate Value", bits: 16, ranges: [[0, 15]] },
    { field: "shamt", label: "Shift Amount", bits: 5, ranges: [[6, 10]] },
    { field: "funct", label: "Function Code", bits: 6, ranges: [[0, 5]] },
    { field: "address", label: "Jump Address", bits: 26, ranges: [[0, 25]] },
  ],
  instruction_types: [
    {
      type: "R",
      description: "Register-type instruction",
      fields: ["opcode", "rs", "rt", "rd", "shamt", "funct"],
      default_field_values: { opcode: 0 },
      default_operands: [["rd", "register"], ["rs", "register"], ["rt", "register"]],
    },
    { type: "I", description: "Immediate-type instruction", fields: ["opcode", "rs", "rt", "imm"] },
    { type: "J", description: "Jump-type instruction", fields: ["opcode", "address"] },
  ],
  instruction_set_config: [
    {
      field_values: { opcode: 0x00, funct: 0x20 },
      mnemonic: "add",
      type: "R",
      operands: [["rd", "register"], ["rs", "register"], ["rt", "register"]],
      description: "Add two registers and store the result in a destination register.",
    },
    {
      field_values: { opcode: 0x00, funct: 0x2a },
      mnemonic: "slt",
      type: "R",
      operands: [["rd", "register"], ["rs", "register"], ["rt", "register"]],
      description: "Set the destination register to 1 if rs is less than rt (signed), else 0.",
    },
    {
      mnemonic: "addi",
      type: "I",
      operands: [["rt", "register"], ["rs", "register"], ["imm", "raw_value"]],
      description: "Add an immediate value to a register and store the result in a destination register.",
      field_values: { opcode: 0x08 },
    },
    {
      field_values: { opcode: 0x04 },
      mnemonic: "beq",
      type: "I",
      operands: [["rs", "register"], ["rt", "register"], ["imm", "label_relative"]],
      description: "Branch to a label if two registers are equal.",
    },
    {
      mnemonic: "lw",
      type: "I",
      operands: [["rt", "register"], ["imm", "memory_address", "rs"]],
      description: "Load a word from memory into a register.",
      field_values: { opcode: 0x23 },
    },
    {
      mnemonic: "sw",
      type: "I",
      operands: [["rt", "register"], ["imm", "memory_address", "rs"]],
      description: "Store a word from a register into memory.",
      field_values: { opcode: 0x2B },
    },
    {
      field_values: { opcode: 0x00, funct: 0x00 },
      mnemonic: "nop",
      type: "R",
      operands: [],
      description:
        "No operation. This instruction does nothing and is often used for timing or alignment purposes.",
    },
    {
      field_values: { opcode: 0x3f },
      mnemonic: "halt",
      type: "J",
      operands: [],
      description:
        "Stop the program: the simulator finishes just before this instruction executes. It decodes to all-zero control signals, so the datapath treats it as a safe no-op.",
    },
  ],
};

/** Structural deep copy of an assembler/ISA configuration. */
export function cloneAssemblerConfig(config: AssemblerConfig): AssemblerConfig {
  const normalized = normalizeAssemblerConfig(config);
  return {
    fields: normalized.fields.map((field) => ({ ...field, ranges: field.ranges.map((range) => [...range] as [number, number]) })),
    instruction_types: normalized.instruction_types.map((type) => ({
      ...type,
      default_field_values: type.default_field_values ? { ...type.default_field_values } : undefined,
      default_operands: type.default_operands
        ? type.default_operands.map((operand) => [...operand] as (typeof operand))
        : undefined,
    })),
    instruction_set_config: normalized.instruction_set_config.map((instruction) => ({
      ...instruction,
      field_values: instruction.field_values ? { ...instruction.field_values } : undefined,
      operands: instruction.operands.map((operand) => [...operand] as (typeof operand)),
    })),
  };
}
