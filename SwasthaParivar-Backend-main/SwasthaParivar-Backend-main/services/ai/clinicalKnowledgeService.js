const KNOWLEDGE_ENTRIES = [
  {
    id: "dengue",
    title: "Dengue and warning signs",
    source: "World Health Organization",
    url: "https://www.who.int/news-room/fact-sheets/detail/dengue-and-severe-dengue",
    keywords: ["dengue"],
    summary: "Dengue can cause fever, headache, body aches and rash. Severe symptoms can appear after fever subsides, including severe abdominal pain, continued vomiting, or bleeding. Suspected severe symptoms need urgent care.",
  },
  {
    id: "acid_reflux",
    title: "Heartburn and acid reflux",
    source: "NHS",
    url: "https://www.nhs.uk/conditions/heartburn-and-acid-reflux/",
    keywords: ["acid reflux", "heartburn", "acidity"],
    summary: "Reflux symptoms can worsen after meals or when lying down. The NHS describes ways to reduce symptoms and when to speak with a clinician, including trouble swallowing or symptoms that keep returning.",
  },
  {
    id: "blood_test_preparation",
    title: "Preparing for a blood test",
    source: "NHS",
    url: "https://www.nhs.uk/tests-and-treatments/blood-tests/",
    keywords: ["blood test", "blood tests", "fasting test"],
    summary: "Preparation depends on the particular test. The person arranging the test should tell you if you need to avoid food or drink or make any other preparations.",
  },
  {
    id: "emergency_red_flags",
    title: "Emergency red flags",
    source: "MedlinePlus",
    url: "https://medlineplus.gov/ency/article/001927.htm",
    keywords: [
      "chest pain",
      "breathing",
      "shortness of breath",
      "stroke",
      "seizure",
      "unconscious",
      "bleeding",
      "confusion",
      "fainting",
    ],
    summary:
      "Chest pain, severe breathing difficulty, stroke-like symptoms, seizure, unconsciousness, severe bleeding, or new confusion should be treated as urgent warning signs requiring emergency care.",
  },
  {
    id: "fever_child",
    title: "Fever in children",
    source: "NHS",
    url: "https://www.nhs.uk/symptoms/fever-in-children/",
    keywords: ["fever", "temperature", "child", "infant", "baby", "newborn", "toddler"],
    requiredAny: ["child", "infant", "baby", "newborn", "toddler"],
    summary:
      "Fever risk depends on age, hydration, alertness, breathing, duration, and associated symptoms. Infants and children with breathing trouble, dehydration, unusual drowsiness, seizures, or persistent high fever need medical review.",
  },
  {
    id: "blood_pressure_warning",
    title: "Blood pressure warning signs",
    source: "American Heart Association",
    url: "https://www.heart.org/en/health-topics/high-blood-pressure/understanding-blood-pressure-readings/when-to-call-911-for-high-blood-pressure",
    keywords: ["blood pressure", "bp", "hypertension", "headache", "dizziness"],
    requiredAny: ["blood pressure", "bp", "hypertension"],
    summary:
      "Very high blood pressure with chest pain, breathlessness, neurological symptoms, vision changes, or severe headache can be dangerous and should be escalated urgently.",
  },
  {
    id: "diabetes_sick_day",
    title: "Diabetes sick-day safety",
    source: "CDC",
    url: "https://www.cdc.gov/diabetes/living-with/managing-sick-days.html",
    keywords: ["diabetes", "blood sugar", "glucose", "insulin", "metformin", "vomiting", "dizziness"],
    requiredAny: ["diabetes", "diabetic", "blood sugar", "glucose", "insulin", "metformin"],
    summary:
      "People with diabetes need extra caution during illness, vomiting, poor intake, dizziness, or abnormal glucose readings. Very low or very high readings, confusion, dehydration, or persistent vomiting need clinician advice.",
  },
  {
    id: "pregnancy_warning",
    title: "Pregnancy warning signs",
    source: "CDC Hear Her",
    url: "https://www.cdc.gov/hearher/maternal-warning-signs/index.html",
    keywords: ["pregnant", "pregnancy", "postpartum", "bleeding", "headache", "swelling", "fever"],
    requiredAny: ["pregnant", "pregnancy", "postpartum"],
    summary:
      "Pregnancy and postpartum symptoms need a lower threshold for clinician review, especially bleeding, severe abdominal pain, severe headache, vision changes, swelling, fever, fainting, or reduced fetal movement.",
  },
  {
    id: "medicine_safety",
    title: "Medicine safety",
    source: "NHS Medicines A to Z",
    url: "https://www.nhs.uk/medicines/",
    keywords: ["medicine", "medication", "tablet", "dose", "dosage", "allergy", "side effect"],
    summary:
      "The medicine directory has individual pages on how to take a medicine and which side effects to watch for. Search for the exact medicine named on the label.",
  },
];

const normalize = (value = "") => String(value || "").toLowerCase();

export function retrieveClinicalKnowledge(message = "", context = {}) {
  const haystack = [
    message,
    ...(context.conditions || []),
    ...(context.medications || []),
    ...(context.allergies || []),
    context.pregnancyStatus || "",
    context.childSensitive ? "child" : "",
  ]
    .map(normalize)
    .join(" ");

  const words = ` ${haystack.replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  const matches = (keyword) => words.includes(` ${normalize(keyword).replace(/[^\p{L}\p{N}]+/gu, " ")} `);

  return KNOWLEDGE_ENTRIES.map((entry) => {
    if (
      Array.isArray(entry.requiredAny) &&
      !entry.requiredAny.some(matches)
    ) {
      return { ...entry, score: 0 };
    }

    const score = entry.keywords.reduce(
      (total, keyword) => total + Number(matches(keyword)),
      0
    );

    return { ...entry, score };
  })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map(({ score, ...entry }) => entry);
}

export function formatKnowledgeForPrompt(entries = []) {
  if (!entries.length) {
    return "No specific trusted-source snippets matched. Stay cautious and ask for missing context.";
  }

  return entries
    .map(
      (entry) =>
        `- ${entry.title}: ${entry.summary} Source: ${entry.source} (${entry.url})`
    )
    .join("\n");
}

export default {
  retrieveClinicalKnowledge,
  formatKnowledgeForPrompt,
};
