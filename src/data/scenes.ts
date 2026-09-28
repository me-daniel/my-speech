// Role-play scenes, one per unit (plan §4.7, §8.2). Short scenes reuse the current or an earlier unit's scene;
// the milestone scene runs once when a unit is finished.

export interface Scene {
  id: string;
  unit: number;
  title: string;
  setting: string; // for the model
  goal: string; // shown to Daniel, in English
  persona: {
    name: string;
    role: string;
    register: "tú" | "usted"; // how the persona addresses Daniel
    voice: string; // Azure voice
    region: "MX" | "CO";
  };
}

const MEMO = { name: "Memo", role: "a friendly 24-year-old from Guadalajara; you know his girlfriend well (to him she's \"tu novia\")", register: "tú", voice: "es-MX-JorgeNeural", region: "MX" } as const;
const FER = { name: "Fer", role: "a cheerful 23-year-old from Guadalajara; you know his girlfriend well (to him she's \"tu novia\")", register: "tú", voice: "es-MX-DaliaNeural", region: "MX" } as const;

export const SCENES: Scene[] = [
  { id: "meet-memo", unit: 1, title: "Meeting Memo", setting: "At a friend's house party in Guadalajara; Memo walks up to Daniel.", goal: "Introduce yourself and ask Memo about himself.", persona: MEMO },
  { id: "carne-asada", unit: 2, title: "At the carne asada", setting: "A Sunday carne asada in a backyard; Fer is chatting with Daniel.", goal: "Keep the chat going: react, ask back, say when you don't understand.", persona: FER },
  { id: "taqueria", unit: 3, title: "At the taquería", setting: "A busy taquería in Guadalajara at night; a waiter takes Daniel's order.", goal: "Order food and a drink, ask if it's spicy, ask for the bill.", persona: { name: "Don Chuy", role: "a friendly older waiter at the taquería", register: "usted", voice: "es-MX-CecilioNeural", region: "MX" } },
  { id: "friends-life", unit: 4, title: "Getting to know Fer", setting: "Sitting at a café with Fer, talking about family, work and life in Germany.", goal: "Talk about your family and work, and ask about hers.", persona: FER },
  { id: "weekend-plans", unit: 5, title: "Weekend plans", setting: "Memo calls Daniel to make plans for Saturday night.", goal: "Agree on what to do, when and where to meet.", persona: MEMO },
  { id: "mercado", unit: 6, title: "At the market", setting: "A stall at Mercado San Juan de Dios; the vendor sells fruit and snacks.", goal: "Ask what things are, what they cost, and buy something.", persona: { name: "Doña Lupe", role: "a warm older market vendor", register: "usted", voice: "es-MX-BeatrizNeural", region: "MX" } },
  { id: "girlfriend-text", unit: 7, title: "Texting your girlfriend", setting: "Daniel's Colombian girlfriend is texting him from her friend's place in Guadalajara.", goal: "Tell her how your day was and make a plan for tonight.", persona: { name: "your girlfriend", role: "Daniel's Colombian girlfriend (from Colombia, living in Guadalajara), affectionate and playful", register: "tú", voice: "es-CO-SalomeNeural", region: "CO" } },
  { id: "favor", unit: 8, title: "Asking a favor", setting: "Daniel needs help from Memo: he wants to surprise his girlfriend and needs ideas.", goal: "Explain what you want to do and ask Memo for help.", persona: MEMO },
  { id: "uber", unit: 9, title: "In the Uber", setting: "Daniel is in an Uber to Chapultepec; the driver is chatty.", goal: "Confirm where you're going, chat about the city, say how many people.", persona: { name: "Don Beto", role: "a chatty middle-aged Uber driver", register: "usted", voice: "es-MX-GerardoNeural", region: "MX" } },
  { id: "directions", unit: 10, title: "Lost in the Centro", setting: "Daniel is lost in the Centro Histórico and asks a young local for directions.", goal: "Ask where something is and understand the directions.", persona: FER },
  { id: "fiesta", unit: 11, title: "At the fiesta", setting: "Late at a party; Memo is in a great mood and uses a lot of slang.", goal: "Understand the slang, react like a local, say goodbye.", persona: MEMO },
];

export function sceneById(id: string): Scene | undefined {
  return SCENES.find((s) => s.id === id);
}
