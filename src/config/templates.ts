import { ArchitectureConfig } from "../shared/types/architecture";
import { ProjectEditor } from "../shared/types/project";
import { MIPS_ASSEMBLER_CONFIG } from "./isa-presets";
import { MIPS_PIPELINED_MODULES, MIPS_PIPELINED_NETS } from "./mips-pipelined-datapath";

export const BLANK_ARCHITECTURE: ArchitectureConfig = {
    name: 'Blank',
    description: 'A completely empty architecture.',
    modules: [],
    nets: [],
    configuration: {
        pipeline: {
            enabled: false,
            stages: [],
        },
        assembler: {
            mappings: [],
        },
        isa: {
            format_name: 'Custom',
            total_bits: 32,
            fields: [],
            instruction_types: [],
            instruction_set_config: [],
        }
    }
};

export const MIPS_ISA_DEFINITION = MIPS_ASSEMBLER_CONFIG;

export const MIPS_PIPELINED_ARCHITECTURE: ArchitectureConfig = {
    name: 'Pipelined MIPS',
    description: 'A classic five-stage pipelined MIPS architecture.',
    // The golden pipelined datapath — the same serialized netlist the
    // headless golden-pipeline check executes (see
    // src/config/mips-pipelined-datapath.ts for the layout, wiring, hazard
    // and delay-slot documentation). The designators `imem` (assembler
    // mapping target) and `pc` (halt detection) are load-bearing and must
    // stay stable, as are the managed boundary registers
    // `ifId`/`idEx`/`exMem`/`memWb` (settings reconciliation + stage
    // visualizer). Branches resolve in MEM and nothing is flushed — the
    // three instructions behind a taken branch execute as delay slots.
    modules: MIPS_PIPELINED_MODULES,
    nets: MIPS_PIPELINED_NETS,
    configuration: {
        pipeline: {
            enabled: true,
            stages: [
                { id: 'IF', name: 'Instruction Fetch' },
                { id: 'ID', name: 'Instruction Decode' },
                { id: 'EX', name: 'Execute' },
                { id: 'MEM', name: 'Memory' },
                { id: 'WB', name: 'Write Back' },
            ],
        },
        assembler: {
            mappings: [
                { editorId: 'main', memoryModuleIds: ['imem'] }
            ],
        },
        isa: MIPS_ISA_DEFINITION
    }
};

export interface ProjectTemplate {
    id: string;
    name: string;
    description: string;
    icon: string;
    architecture: ArchitectureConfig;
    initialSoftware?: ProjectEditor[];
}

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
    {
        id: 'blank',
        name: 'Blank Project',
        description: 'Start from scratch with no components.',
        icon: 'IconCpu',
        architecture: BLANK_ARCHITECTURE,
        initialSoftware: [
            // { id: 'main', name: 'main.s', sourceCode: '' }
        ]
    },
    {
        id: 'mips-pipelined',
        name: 'MIPS Pipeline',
        description: 'Pre-configured five-stage pipelined MIPS CPU.',
        icon: 'IconStack2',
        architecture: MIPS_PIPELINED_ARCHITECTURE,
        // Pipelined square-by-repeated-addition (result = 49), restructured
        // for the base pipeline.
        // Classic semantics — no forwarding, no stalls: every read-after-
        // write pair is padded to 4+ instructions of separation (the
        // register-file write commits at the edge and ID reads it the cycle
        // after WB). Branches resolve in MEM and nothing is flushed, so
        // each taken branch carries three nop delay slots that always
        // execute; and the halt check fires the moment the PC reaches the
        // halt word, so the tail pads the final store until its MEM write
        // has landed.
        initialSoftware: [
            {
                id: 'main', name: 'main.s', sourceCode:
                    '.data\n' +
                    'value:  .word 7\n' +
                    'result: .word 0\n' +
                    '\n' +
                    '.text\n' +
                    'main:\n' +
                    '    lw   $t0, value         # $t0 = 7\n' +
                    '    nop\n' +
                    '    nop\n' +
                    '    nop\n' +
                    '    nop                    # fill: $t0 readable from here on\n' +
                    '    addi $t1, $zero, 0     # sum = 0\n' +
                    '    addi $t2, $zero, 0     # i = 0\n' +
                    '    nop\n' +
                    '    nop\n' +
                    '    nop                    # fill: $t1/$t2 readable\n' +
                    'loop:\n' +
                    '    add  $t1, $t1, $t0     # sum += value\n' +
                    '    nop\n' +
                    '    nop\n' +
                    '    nop                    # fill\n' +
                    '    addi $t2, $t2, 1       # i += 1\n' +
                    '    nop\n' +
                    '    nop\n' +
                    '    nop                    # fill\n' +
                    '    slt  $t3, $t2, $t0     # $t3 = i < value\n' +
                    '    nop\n' +
                    '    nop\n' +
                    '    nop                    # fill: $t3 readable by the branch\n' +
                    '    beq  $t3, $zero, done  # exit when i >= value (taken on exit)\n' +
                    '    nop                    # delay slot 1 (always executes)\n' +
                    '    nop                    # delay slot 2\n' +
                    '    nop                    # delay slot 3\n' +
                    '    beq  $zero, $zero, loop # always taken (3 delay slots)\n' +
                    '    nop                    # delay slot 1 (re-executed every iteration)\n' +
                    '    nop                    # delay slot 2\n' +
                    '    nop                    # delay slot 3\n' +
                    'done:\n' +
                    '    sw   $t1, result       # result = 49\n' +
                    '    nop\n' +
                    '    nop\n' +
                    '    nop\n' +
                    '    nop                    # the store lands its MEM write before the halt\n' +
                    '    halt\n'
            }
        ],
    }
];
