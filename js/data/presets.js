/**
 * Пресеты «пациента»: исходные состояния камер, применяемые после сброса опыта.
 * Не заменяют модели, а меняют стартовые параметры: почечный/печёночный клиренс,
 * исходный калий, CYP2E1 и запас глутатиона. Healthy ничего не меняет.
 */
export const PRESETS = [
  {
    id: 'healthy',
    title: 'Здоровый организм',
    desc: 'Без хронических изменений: почечный и печёночный клиренс 100 %, обычный запас глутатиона.',
    apply: null,
  },
  {
    id: 'ckd',
    title: 'ХБП: снижение клиренса почек',
    desc: 'Хроническая болезнь почек: почечный клиренс 35 % (дигоксин, фуросемид, метформин, стрептомицин выводятся медленнее), исходный K⁺ 5,6 мМ — риск гиперкалиемии.',
    apply(world) {
      const hemo = world.getObject('hemodynamics').state;
      hemo.renalClear = 0.35;
      hemo.medium.potassium = (hemo.medium.potassium || 0) + 5600;
      const cardio = world.getObject('cardiomyocyte').state;
      cardio.medium.potassium = (cardio.medium.potassium || 0) + 5600;
    },
  },
  {
    id: 'cirrhosis',
    title: 'Цирроз печени',
    desc: 'Печёночный клиренс 40 % (пропранолол, верапамил, диазепам, аспирин действуют дольше), CYP2E1 снижен (0,15 вместо 0,3), исходный глутатион гепатоцита 55 %.',
    apply(world) {
      const hemo = world.getObject('hemodynamics').state;
      hemo.hepaticClear = 0.4;
      const hep = world.getObject('hepatocyte').state;
      hep.cypBase = 0.15;
      hep.cyp = 0.15;
      hep.gsh = 0.55;
      hep.glycogen = 0.35;
    },
  },
];

export function getPreset(id) {
  return PRESETS.find((p) => p.id === id) || PRESETS[0];
}

/** Применить пресет к миру (после reset). Возвращает применённый пресет. */
export function applyPreset(world, id) {
  const preset = getPreset(id);
  if (preset.apply) preset.apply(world);
  return preset;
}
