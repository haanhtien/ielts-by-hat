/**
 * Official IELTS Writing Band Score Utilities
 * - Each task is scored on 4 equal criteria (0.0 – 9.0):
 *   Task 1: TA (Task Achievement), CC, LR, GRA
 *   Task 2: TR (Task Response), CC, LR, GRA
 * - Task Band = average of 4 criteria rounded to nearest 0.5
 * - Overall Writing Band (when both Task 1 & Task 2 are present):
 *     (Task 1 × 1 + Task 2 × 2) / 3, rounded to nearest 0.5
 *   (Task 1 carries 1/3 weight, Task 2 carries 2/3 weight)
 * - Single-task Writing tests (Task 1 Only or Task 2 Only):
 *     Overall Writing Band = that task's Band
 */

export function roundToHalfBand(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return null;
  const clamped = Math.max(0, Math.min(9, num));
  return Math.round(clamped * 2) / 2;
}

export function inferWritingTaskNumber(taskObj, taskId = '', index = 0) {
  if (taskObj?.taskNumber === 1 || taskObj?.taskNumber === 2) return taskObj.taskNumber;
  const label = `${taskObj?.title || ''} ${taskId || ''}`;
  if (/task\s*2\b|t2\b|essay/i.test(label)) return 2;
  if (/task\s*1\b|t1\b/i.test(label)) return 1;
  return index === 1 ? 2 : 1;
}

export function getCriteriaDefsForTask(taskNumber) {
  return [
    {
      key: 'tr',
      short: taskNumber === 1 ? 'TA' : 'TR',
      label: taskNumber === 1 ? 'Task Achievement (TA)' : 'Task Response (TR)'
    },
    { key: 'cc', short: 'CC', label: 'Coherence & Cohesion (CC)' },
    { key: 'lr', short: 'LR', label: 'Lexical Resource (LR)' },
    { key: 'gra', short: 'GRA', label: 'Grammar (GRA)' }
  ];
}

export function computeTaskBandFromCriteria(criteria) {
  if (!criteria) return null;
  const nums = ['tr', 'cc', 'lr', 'gra']
    .map((k) => criteria[k])
    .filter((v) => v !== '' && v !== null && v !== undefined && !Number.isNaN(Number(v)))
    .map(Number);
  if (nums.length !== 4) return null;
  return roundToHalfBand(nums.reduce((a, b) => a + b, 0) / 4);
}

export function sanitizeTaskScoresForSave(taskScoresDraft = {}, taskDescriptors = []) {
  const out = {};
  for (const desc of taskDescriptors) {
    const raw = taskScoresDraft[desc.id];
    if (!raw) continue;
    const crit = raw.criteria || {};
    const parsedCrit = {
      tr: crit.tr !== '' && crit.tr !== null && crit.tr !== undefined ? Number(crit.tr) : null,
      cc: crit.cc !== '' && crit.cc !== null && crit.cc !== undefined ? Number(crit.cc) : null,
      lr: crit.lr !== '' && crit.lr !== null && crit.lr !== undefined ? Number(crit.lr) : null,
      gra: crit.gra !== '' && crit.gra !== null && crit.gra !== undefined ? Number(crit.gra) : null
    };
    const hasAnyCrit = Object.values(parsedCrit).some((v) => v !== null && !Number.isNaN(v));
    const parsedBand =
      raw.band !== '' && raw.band !== null && raw.band !== undefined && !Number.isNaN(Number(raw.band))
        ? roundToHalfBand(Number(raw.band))
        : computeTaskBandFromCriteria(parsedCrit);

    if (hasAnyCrit || parsedBand !== null) {
      out[desc.id] = {
        taskNumber: desc.taskNumber,
        band: parsedBand,
        criteria: hasAnyCrit ? parsedCrit : null
      };
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * Compute official IELTS Writing overall band from per-task scores.
 * taskDescriptors: [{ id, taskNumber, title }]
 * taskScoresMap: { [taskId]: { band, criteria } }
 */
export function computeOverallWritingBand(taskDescriptors = [], taskScoresMap = {}) {
  if (!Array.isArray(taskDescriptors) || taskDescriptors.length === 0) {
    return { overall: null, rawAverage: null, formula: '', task1Band: null, task2Band: null, isSingleTask: false };
  }

  const getBand = (desc) => {
    const entry = taskScoresMap?.[desc.id];
    if (!entry) return null;
    if (entry.band !== '' && entry.band !== null && entry.band !== undefined && !Number.isNaN(Number(entry.band))) {
      return Number(entry.band);
    }
    return computeTaskBandFromCriteria(entry.criteria);
  };

  if (taskDescriptors.length === 1) {
    const only = taskDescriptors[0];
    const b = getBand(only);
    if (b === null) {
      return {
        overall: null,
        rawAverage: null,
        formula: `Enter scores for Task ${only.taskNumber} to calculate Band`,
        task1Band: only.taskNumber === 1 ? null : null,
        task2Band: only.taskNumber === 2 ? null : null,
        isSingleTask: true
      };
    }
    const rounded = roundToHalfBand(b);
    return {
      overall: rounded,
      rawAverage: b,
      formula: `Single Task (Task ${only.taskNumber} Only) → Band ${rounded.toFixed(1)}`,
      task1Band: only.taskNumber === 1 ? rounded : null,
      task2Band: only.taskNumber === 2 ? rounded : null,
      isSingleTask: true
    };
  }

  const t1Desc = taskDescriptors.find((d) => d.taskNumber === 1) || taskDescriptors[0];
  const t2Desc = taskDescriptors.find((d) => d.taskNumber === 2) || taskDescriptors[1];
  const t1 = getBand(t1Desc);
  const t2 = getBand(t2Desc);

  if (t1 !== null && t2 !== null) {
    const raw = (t1 * 1 + t2 * 2) / 3;
    const rounded = roundToHalfBand(raw);
    return {
      overall: rounded,
      rawAverage: raw,
      formula: `(Task 1: ${t1.toFixed(1)} × 1 + Task 2: ${t2.toFixed(1)} × 2) ÷ 3 = ${raw.toFixed(2)} → Band ${rounded.toFixed(1)}`,
      task1Band: t1,
      task2Band: t2,
      isSingleTask: false
    };
  }

  return {
    overall: null,
    rawAverage: null,
    formula:
      t1 === null && t2 === null
        ? 'Formula: (Task 1 × 1 + Task 2 × 2) ÷ 3 (Task 2 has double weight)'
        : t1 === null
          ? 'Enter Task 1 score to auto-calculate Overall Band'
          : 'Enter Task 2 score to auto-calculate Overall Band',
    task1Band: t1,
    task2Band: t2,
    isSingleTask: false
  };
}
