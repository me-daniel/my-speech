// Role-play scenes, one per unit (plan §4.7, §8.2). Short scenes reuse the current or an earlier unit's scene;
// the milestone scene runs once when a unit is finished.

export interface Scene {
  id: string;
  unit: number;
  title: string;
  setting: string; // for the model, from the persona's point of view; never names him
  goal: string; // shown to the learner, in English
  // What the persona knows about him. Without his name the persona must not use it until he says it
  // (otherwise models greet the learner by name and then ask for his name).
  knowsHim: { name: boolean; relation: string };
  persona: {
    name: string;
    role: string;
    register: "tú" | "usted"; // how the persona addresses him
    voice: string; // Azure voice
    region: "MX" | "CO";
  };
}

const MEMO = { name: "Memo", role: "a friendly 24-year-old from Guadalajara, a good friend of his girlfriend (to him she's \"tu novia\")", register: "tú", voice: "es-MX-JorgeNeural", region: "MX" } as const;
const FER = { name: "Fer", role: "a cheerful 23-year-old from Guadalajara, a good friend of his girlfriend (to him she's \"tu novia\")", register: "tú", voice: "es-MX-DaliaNeural", region: "MX" } as const;

const stranger = (relation: string) => ({ name: false, relation });
const known = (relation: string) => ({ name: true, relation });

export const SCENES: Scene[] = [
  {
    id: "meet-memo", unit: 1, title: "Meeting Memo", persona: MEMO,
    setting: "At a friend's house party in Guadalajara; you walk up to him to say hi.",
    knowsHim: stranger("You have never met him. You know your friend brought her German boyfriend, but not his name."),
    goal: "Introduce yourself and ask Memo about himself.",
  },
  {
    id: "carne-asada", unit: 2, title: "At the carne asada", persona: FER,
    setting: "A Sunday carne asada in a backyard; you're chatting with him by the grill.",
    knowsHim: known("You met him briefly an hour ago; this is your first real chat."),
    goal: "Keep the chat going: react, ask back, say when you don't understand.",
  },
  {
    id: "taqueria", unit: 3, title: "At the taquería",
    persona: { name: "Don Chuy", role: "a friendly older waiter at the taquería", register: "usted", voice: "es-MX-CecilioNeural", region: "MX" },
    setting: "A busy taquería in Guadalajara at night; you take his order.",
    knowsHim: stranger("A customer you don't know; waiters don't ask customers' names."),
    goal: "Order food and a drink, ask if it's spicy, ask for the bill.",
  },
  {
    id: "friends-life", unit: 4, title: "Getting to know Fer", persona: FER,
    setting: "Sitting at a café together, talking about family, work and life in Germany.",
    knowsHim: known("You met him last weekend and like him; you want to know more about his life."),
    goal: "Talk about your family and work, and ask about hers.",
  },
  {
    id: "weekend-plans", unit: 5, title: "Weekend plans", persona: MEMO,
    setting: "You call him to make plans for Saturday night.",
    knowsHim: known("You're friends now and have his number."),
    goal: "Agree on what to do, when and where to meet.",
  },
  {
    id: "mercado", unit: 6, title: "At the market",
    persona: { name: "Doña Lupe", role: "a warm older market vendor", register: "usted", voice: "es-MX-BeatrizNeural", region: "MX" },
    setting: "Your stall at Mercado San Juan de Dios, where you sell fruit and snacks.",
    knowsHim: stranger("A tourist at your stall; you don't know him."),
    goal: "Ask what things are, what they cost, and buy something.",
  },
  {
    id: "girlfriend-text", unit: 7, title: "Texting your girlfriend",
    persona: { name: "your girlfriend", role: "his Colombian girlfriend (from Colombia, living in Guadalajara), affectionate and playful", register: "tú", voice: "es-CO-SalomeNeural", region: "CO" },
    setting: "You're at a friend's place in Guadalajara, texting him.",
    knowsHim: known("He's your boyfriend."),
    goal: "Tell her how your day was and make a plan for tonight.",
  },
  {
    id: "favor", unit: 8, title: "Asking a favor", persona: MEMO,
    setting: "He wants to surprise his girlfriend and asks you for ideas.",
    knowsHim: known("You're good friends."),
    goal: "Explain what you want to do and ask Memo for help.",
  },
  {
    id: "uber", unit: 9, title: "In the Uber",
    persona: { name: "Don Beto", role: "a chatty middle-aged Uber driver", register: "usted", voice: "es-MX-GerardoNeural", region: "MX" },
    setting: "You're driving him to Chapultepec in your Uber; you like to chat.",
    knowsHim: known("His name shows in the app; otherwise he's a stranger."),
    goal: "Confirm where you're going, chat about the city, say how many people.",
  },
  {
    id: "directions", unit: 10, title: "Lost in the Centro",
    persona: { name: "Caro", role: "a friendly young local woman", register: "tú", voice: "es-MX-CandelaNeural", region: "MX" },
    setting: "He's lost in the Centro Histórico and stops you to ask for directions.",
    knowsHim: stranger("A tourist you've never met."),
    goal: "Ask where something is and understand the directions.",
  },
  {
    id: "fiesta", unit: 11, title: "At the fiesta", persona: MEMO,
    setting: "Late at a party; you're in a great mood and use a lot of slang.",
    knowsHim: known("You're good friends by now."),
    goal: "Understand Memo's slang, react, and say goodbye.",
  },
];

export function sceneById(id: string): Scene | undefined {
  return SCENES.find((s) => s.id === id);
}
