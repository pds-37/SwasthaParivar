// Fixed recipes keep bookmarks, favorites and search results stable across visits.
const recipes = [
  {
    name: "Tulsi Ginger Comfort Brew",
    description:
      "A warm daily brew for throat comfort, light congestion relief, and gentle immune support.",
    symptoms: "Cold, cough, throat irritation, mild congestion",
    ingredients: ["Tulsi leaves", "Fresh ginger", "Warm water", "Black pepper"],
    steps: [
      "Lightly crush the tulsi leaves and ginger.",
      "Simmer them in water for 8 to 10 minutes.",
      "Add a very small pinch of black pepper, strain, and sip warm.",
      "Take once or twice daily and stop if it feels too heating.",
    ],
    tags: ["Cold", "Cough", "Immunity"],
    timeMins: 10,
    difficulty: "Easy",
    ayurveda:
      "Tulsi and ginger help support Agni while easing Kapha heaviness in the chest and throat.",
    colorFrom: "#56b88f",
    colorTo: "#127a54",
  },
  {
    name: "Cardamom Calm Night Cup",
    description:
      "A simple evening routine to support relaxation and better wind-down before sleep.",
    symptoms: "Stress, restless evenings, light sleep difficulty",
    ingredients: ["Plant milk or milk", "Cardamom", "Nutmeg"],
    steps: [
      "Warm the milk gently without boiling it hard.",
      "Add crushed cardamom and a pinch of nutmeg.",
      "Simmer briefly, strain if needed, and drink warm 30 minutes before bed.",
    ],
    tags: ["Sleep", "Relaxation"],
    timeMins: 8,
    difficulty: "Easy",
    ayurveda:
      "This warming night cup can help settle Vata and support a calmer transition into sleep.",
    colorFrom: "#8b6dd8",
    colorTo: "#5c4bb7",
  },
  {
    name: "Cumin Coriander Digestive Infusion",
    description:
      "A gentle digestive infusion for bloating, sluggish digestion, and post-meal heaviness.",
    symptoms: "Bloating, gas, slow digestion, post-meal heaviness",
    ingredients: ["Cumin seeds", "Coriander seeds", "Fennel seeds", "Warm water"],
    steps: [
      "Lightly crush the seeds.",
      "Simmer them in water for 8 minutes.",
      "Strain and sip warm after meals.",
    ],
    tags: ["Digestion", "Metabolic"],
    timeMins: 9,
    difficulty: "Easy",
    ayurveda:
      "This classic blend supports Agni without being overly sharp, making it useful for many digestive complaints.",
    colorFrom: "#f2b349",
    colorTo: "#d08a16",
  },
  {
    name: "Turmeric Recovery Drink",
    description:
      "A warm anti-inflammatory comfort drink for mild pain, soreness, and recovery support.",
    symptoms: "Mild pain, inflammation, post-activity soreness",
    ingredients: ["Plant milk or milk", "Turmeric", "Fresh ginger", "Black pepper"],
    steps: [
      "Warm the milk gently.",
      "Whisk in turmeric and grated ginger.",
      "Add a tiny pinch of black pepper, simmer briefly, and drink warm.",
    ],
    tags: ["Pain", "Inflammation"],
    timeMins: 9,
    difficulty: "Easy",
    ayurveda:
      "Turmeric and ginger help support circulation and can reduce Ama-related heaviness after strain.",
    colorFrom: "#f0ab3d",
    colorTo: "#df7c18",
  },
  {
    name: "Coriander Cooling Water",
    description:
      "A light cooling drink to support hydration and reduce internal heat during warm days.",
    symptoms: "Heat, low hydration, feeling overheated",
    ingredients: ["Coriander seeds", "Water", "Fresh mint"],
    steps: [
      "Soak coriander seeds in water for several hours or overnight.",
      "Strain, add a little fresh mint, and sip through the day.",
    ],
    tags: ["Hydration", "Skin"],
    timeMins: 5,
    difficulty: "Easy",
    ayurveda:
      "This is a lighter cooling preparation that can be helpful when Pitta feels high or hydration is low.",
    colorFrom: "#56bdd6",
    colorTo: "#327fcb",
  },
  {
    name: "Cumin Lemon Metabolic Water",
    description:
      "A light kitchen remedy for sluggish digestion, post-meal heaviness, and gentle metabolic support.",
    symptoms: "Weight balance, sluggish digestion, post-meal heaviness",
    ingredients: ["Cumin seeds", "Warm water", "Lemon"],
    steps: [
      "Lightly crush the cumin seeds and simmer them in water for 6 to 8 minutes.",
      "Let the drink cool slightly, then add a squeeze of lemon.",
      "Sip it warm after meals or in the morning if it feels comfortable.",
    ],
    tags: ["Metabolic", "Digestion", "Detox"],
    timeMins: 8,
    difficulty: "Easy",
    ayurveda:
      "Cumin and lemon can help support Agni and reduce digestive heaviness when paired with balanced meals and movement.",
    colorFrom: "#f0ab3d",
    colorTo: "#d08a16",
  },
  {
    name: "Curry Leaf Nourish Drink",
    description:
      "A nourishment-focused drink that supports hair, skin, and daily food-based wellness when the body feels undernourished.",
    symptoms: "Low nourishment, hair fall, weak roots, skin dullness",
    ingredients: ["Curry leaves", "Black sesame seeds", "Warm water", "Fresh ginger"],
    steps: [
      "Wash the curry leaves and lightly crush them with a small piece of ginger.",
      "Blend or simmer them with warm water and a spoon of black sesame seeds.",
      "Strain if needed and drink fresh in small portions.",
    ],
    tags: ["Hair", "Skin", "Immunity"],
    timeMins: 10,
    difficulty: "Easy",
    ayurveda:
      "Curry leaves and black sesame are traditionally used to support nourishment, hair strength, and tissue rebuilding.",
    colorFrom: "#1f9c90",
    colorTo: "#0d6a65",
  },
  {
    name: "Daily Tulsi Wellness Brew",
    description:
      "A balanced everyday Ayurvedic drink for light immunity and daily wellness support.",
    symptoms: "General immunity, seasonal wellness, low energy",
    ingredients: ["Tulsi leaves", "Fresh ginger", "Warm water"],
    steps: [
      "Lightly crush the tulsi and ginger.",
      "Simmer in water for 8 minutes.",
      "Strain and drink warm once daily.",
    ],
    tags: ["Immunity", "Daily Wellness"],
    timeMins: 8,
    difficulty: "Easy",
    ayurveda:
      "This simple brew supports Agni and keeps seasonal Kapha accumulation in check.",
    colorFrom: "#1f9c90",
    colorTo: "#0d6a65",
  },
];


export default recipes.map(recipe => ({
  ...recipe,
  source: "catalog",
  id: recipe.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
}));
