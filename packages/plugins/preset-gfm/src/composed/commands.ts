import { toggleTaskListCommand } from '../format'
import { toggleStrikethroughCommand } from '../mark'
import {
  addColAfterCommand,
  addColBeforeCommand,
  addRowAfterCommand,
  addRowBeforeCommand,
  deleteSelectedCellsCommand,
  exitTable,
  goToNextTableCellCommand,
  addFootnoteDefinitionCommand,
  goToFootnoteDefinitionCommand,
  goToFootnoteReferenceCommand,
  goToPrevTableCellCommand,
  insertFootnoteCommand,
  removeUnreferencedFootnotesCommand,
  renumberFootnotesCommand,
  insertTableCommand,
  moveColCommand,
  moveRowCommand,
  selectColCommand,
  selectRowCommand,
  selectTableCommand,
  setAlignCommand,
} from '../node'
import { toggleTaskCheckedCommand } from '../plugin'

/// The commands of the preset.
export const commands = [
  goToNextTableCellCommand,
  goToPrevTableCellCommand,
  exitTable,
  insertTableCommand,
  moveRowCommand,
  moveColCommand,
  selectRowCommand,
  selectColCommand,
  selectTableCommand,
  deleteSelectedCellsCommand,
  addRowBeforeCommand,
  addRowAfterCommand,
  addColBeforeCommand,
  addColAfterCommand,
  setAlignCommand,

  toggleStrikethroughCommand,
  toggleTaskListCommand,
  toggleTaskCheckedCommand,

  insertFootnoteCommand,
  goToFootnoteDefinitionCommand,
  goToFootnoteReferenceCommand,
  addFootnoteDefinitionCommand,
  removeUnreferencedFootnotesCommand,
  renumberFootnotesCommand,
]
