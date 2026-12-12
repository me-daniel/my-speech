// A small travel poster for the unit card. The foreground shares the card's ink.
export function Guadalajara() {
  return (
    <svg aria-hidden="true" className="unit-skyline" viewBox="0 0 240 200" fill="none">
      <defs>
        <linearGradient id="sun" x2="0" y2="1">
          <stop stopColor="#ffcf64" />
          <stop offset="1" stopColor="#f77a4b" />
        </linearGradient>
        <g id="spire">
          <path fill="#c56a37" d="M-11 0 0-50 11 0Z" />
          <path fill="#ffd272" d="M-11 0 0-50 2 0Z" />
          <path stroke="#fbe4a6" strokeWidth="1.6" d="M0-46v-11m-3 5h6" />
          <path fill="#dc8148" d="M-12 0h24v68h-24z" />
          <path fill="#ffdc9a" d="M-12 0H5v67h-17z" />
          <path fill="#793f36" d="M-8 20V9a4 4 0 0 1 8 0v11zm0 24V33a4 4 0 0 1 8 0v11z" />
          <path stroke="#a8543e" strokeWidth="3" d="M-14 0h28m-28 23h28m-28 24h28" />
          <path stroke="#fff1c4" strokeWidth="2" d="M-14-2H6m-20 23H6m-20 24H6" />
        </g>
        <path id="agave" d="M0 0q-6-23-36-35 21 2 30 12-13-22-13-40Q-6-51 0-31q1-32 18-48-7 28-6 46 10-21 31-24Q18-36 17-24q10-11 26-9Q23-23 19 0Z" />
      </defs>

      <circle cx="137" cy="101" r="73" fill="url(#sun)" />
      <path fill="#ffe9b0" d="M45 87h54q-1-6-12-6-9-17-22 0-17-1-20 6Zm123-19h72q-6-6-19-6-10-21-29-2-16-2-24 8Z" />
      <path stroke="#ffce79" strokeWidth="2" d="M65 44v12m-6-6h12m123-24v10m-5-5h10M37 117v8m-4-4h8" />
      <path stroke="#52382c" strokeWidth="2.5" strokeLinecap="round" d="M86 72q6-1 10 4 1-6 7-8m40-17q6 0 9 5 2-7 9-8" />

      {/* Foothills, dome and twin towers */}
      <path fill="#598e80" d="m33 145 42-38 12 3 32-21 44 22 38-29 12 2 27-17v108H33Z" />
      <path fill="#2a7169" d="m0 158 69-28 17 3 38-22 26 25 61-37 29 8v74H0Z" />
      <path fill="#f58e59" d="M78 170v-40a24 24 0 0 1 48 0v40Z" />
      <path fill="#ffca76" d="M83 130q2-22 19-24-9 7-9 24Zm16-21V99h6v10Z" />
      <path fill="#ffdea4" d="M77 130h49v42H77z" />
      <path fill="#f0ac64" d="M114 112h68v58h-68z" />
      <use href="#spire" x="122" y="74" />
      <use href="#spire" x="177" y="74" />
      <path fill="#fff0bf" d="M129 164v-46l17-13 18 13v46Z" />
      <path stroke="#a8543e" strokeWidth="3" d="m128 118 18-14 18 14m-34 3h32" />
      <circle cx="146" cy="130" r="5" fill="#ae553c" />
      <path fill="#793f36" d="M139 162v-16a7 7 0 0 1 14 0v16Z" />

      {/* Painted houses and agaves */}
      <path fill="#e36d45" d="M40 177v-31h40v-10h32v43zm136-2v-36h48v36Z" />
      <path fill="#ffbb67" d="M30 176v-22h42v22zm54-40h28v30H84zm92 3h33v36h-33z" />
      <path stroke="#753e35" strokeWidth="5" d="M50 159v8m12-8v8m31-25v10m10-10v10m81-6v9m11-9v9" />
      <path fill="#16433e" d="M0 165q29 6 54-1t76-1q78-24 110 0v25H0Z" />
      <use href="#agave" fill="#113c38" transform="translate(215 175) rotate(-5)" />
      <use href="#agave" fill="#388477" transform="translate(196 183) scale(.63)" />
      <use href="#agave" fill="#21665e" transform="translate(68 184) scale(.65)" />
      <path fill="var(--sky)" d="M0 142q29 17 92 28t148-7v37H0Z" />
    </svg>
  );
}
