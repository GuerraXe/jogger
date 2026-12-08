/**
 * Text of the demo course PDFs. Written like real class notes so the analyser
 * has something realistic to work with. Plain ASCII only: the PDFs use the
 * standard Helvetica font, which has no superscripts or arrows.
 *
 * Block types: a string is a paragraph; { steps, intro } is a numbered
 * procedure; { formula } is a displayed formula; { bullets } is a list.
 */
export const SAMPLES = [
  {
    file: 'cell-biology.pdf',
    subject: 'Biology',
    short: 'BIO 101 - Cell Biology',
    title: 'Introduction to Cell Biology',
    subtitle: 'BIO 101 lecture notes. Units 1-3: cells, membranes and energy.',
    objectives: [
      'Students will be able to compare prokaryotic and eukaryotic cells.',
      'Students will be able to describe the function of the major organelles.',
      'Students will be able to explain how substances cross the cell membrane.',
      'Students will be able to summarize cellular respiration and photosynthesis.',
    ],
    units: [
      {
        title: 'The Cell',
        lessons: [
          {
            title: 'Cell theory',
            blocks: [
              'Cell theory is the principle that all living things are made of cells, that the cell is the basic unit of life, and that all cells come from pre-existing cells. It was developed in the 1800s by Schleiden, Schwann and Virchow.',
              'A prokaryotic cell is a cell that has no nucleus and no membrane-bound organelles. Bacteria and archaea are prokaryotes. Their DNA sits in a region called the nucleoid.',
              'A eukaryotic cell is a cell that keeps its DNA inside a nucleus and contains membrane-bound organelles. Plants, animals, fungi and protists are made of eukaryotic cells. For example, a human liver cell is a eukaryotic cell about ten times wider than a typical bacterium.',
            ],
          },
          {
            title: 'Organelles',
            blocks: [
              'The nucleus is the organelle that stores the cell\'s DNA and controls gene expression. It is surrounded by a double membrane called the nuclear envelope.',
              'The mitochondrion is the organelle that produces most of the cell\'s ATP through cellular respiration. Mitochondria have their own DNA, which supports the idea that they descended from free-living bacteria.',
              'The ribosome is a molecular machine that builds proteins by reading messenger RNA. Ribosomes are found in both prokaryotes and eukaryotes.',
              'The endoplasmic reticulum is a network of membranes that makes proteins and lipids. Rough ER is studded with ribosomes; smooth ER is not.',
              'The Golgi apparatus is the organelle that modifies, sorts and packages proteins for transport. For example, digestive enzymes made in the pancreas pass through the Golgi apparatus before they are secreted.',
              'The chloroplast is the organelle in plant cells where photosynthesis takes place. Like mitochondria, chloroplasts contain their own DNA.',
            ],
          },
        ],
      },
      {
        title: 'Membranes and Transport',
        lessons: [
          {
            title: 'The plasma membrane',
            blocks: [
              'The plasma membrane is the boundary that separates the inside of the cell from its environment. It is a phospholipid bilayer with embedded proteins.',
              'A phospholipid is a molecule with a hydrophilic head and two hydrophobic tails. In water, phospholipids arrange themselves into a bilayer with the tails facing inward.',
              'The fluid mosaic model is the description of the membrane as a flexible layer of lipids in which proteins drift. Cholesterol keeps the membrane fluid across temperatures.',
            ],
          },
          {
            title: 'Passive and active transport',
            blocks: [
              'Diffusion is the movement of particles from an area of higher concentration to an area of lower concentration. It requires no energy from the cell.',
              'Osmosis is the diffusion of water across a selectively permeable membrane. For example, a red blood cell placed in pure water swells and may burst, because water moves into the cell by osmosis.',
              'Active transport is the movement of substances against their concentration gradient using energy from ATP. The sodium-potassium pump is an example of active transport.',
              'Osmosis and diffusion are both passive transport. Remember that active transport is the only one of the three that uses ATP.',
            ],
          },
        ],
      },
      {
        title: 'Energy in Cells',
        lessons: [
          {
            title: 'ATP and cellular respiration',
            blocks: [
              'ATP is the molecule that stores and delivers energy for cell work. Energy is released when its last phosphate group is removed.',
              'Cellular respiration is the process that breaks down glucose to produce ATP. It is the most important energy pathway in this course and will be on the exam.',
              { formula: 'C6H12O6 + 6 O2 = 6 CO2 + 6 H2O + energy (ATP)' },
              {
                intro: 'To follow cellular respiration, trace these steps in order:',
                steps: [
                  'Glycolysis splits glucose into two pyruvate molecules in the cytoplasm.',
                  'Pyruvate enters the mitochondrion and is converted to acetyl-CoA.',
                  'The Krebs cycle releases carbon dioxide and loads electron carriers.',
                  'The electron transport chain uses oxygen to produce most of the ATP.',
                ],
              },
            ],
          },
          {
            title: 'Photosynthesis',
            blocks: [
              'Photosynthesis is the process that converts light energy, carbon dioxide and water into glucose and oxygen. It takes place in the chloroplast.',
              'Chlorophyll is the green pigment that absorbs light energy for photosynthesis.',
              'Photosynthesis and cellular respiration are linked: the products of one are the reactants of the other. For example, the oxygen released by a plant is used by animals for cellular respiration.',
            ],
          },
        ],
      },
    ],
    practice: [
      { q: 'Which organelle produces most of the cell\'s ATP?', a: 'The mitochondrion' },
      { q: 'A red blood cell is placed in pure water. What happens, and why?', a: 'It swells, because water enters by osmosis' },
      { q: 'Does diffusion require ATP?', a: 'No' },
      { q: 'Name the first step of cellular respiration and where it happens.', a: 'Glycolysis, in the cytoplasm' },
    ],
  },

  {
    file: 'intro-psychology.pdf',
    subject: 'Psychology',
    short: 'PSY 110 - Memory and Learning',
    title: 'Psychology of Memory and Learning',
    subtitle: 'PSY 110 study guide. How memories form, why we forget, and how we learn.',
    objectives: [
      'Students will be able to describe the stages of the multi-store model of memory.',
      'Students will be able to explain why forgetting happens and how to reduce it.',
      'Students will be able to distinguish classical and operant conditioning.',
      'Students will be able to apply evidence-based study strategies.',
    ],
    units: [
      {
        title: 'How Memory Works',
        lessons: [
          {
            title: 'The multi-store model',
            blocks: [
              'The multi-store model is a theory that describes memory as three stores: sensory memory, short-term memory and long-term memory. It was proposed by Atkinson and Shiffrin in 1968.',
              'Sensory memory is the brief store that holds raw sensory information for less than a few seconds.',
              'Short-term memory is the limited store that holds a small amount of information for about 20 to 30 seconds without rehearsal. Its capacity is often given as about seven items, plus or minus two.',
              'Long-term memory is the store that holds information for long periods with an apparently unlimited capacity.',
            ],
          },
          {
            title: 'Encoding and working memory',
            blocks: [
              'Encoding is the process of converting information into a form that can be stored in memory. For example, repeating a phone number aloud encodes it acoustically.',
              'Working memory is the active system that holds and manipulates information while you think. Baddeley and Hitch described it as a central executive with supporting subsystems.',
              'Chunking is the strategy of grouping items into larger meaningful units to fit more into short-term memory. For example, the digits 1 9 4 5 2 0 0 1 are easier to hold as the years 1945 and 2001.',
            ],
          },
        ],
      },
      {
        title: 'Forgetting and Remembering',
        lessons: [
          {
            title: 'Why we forget',
            blocks: [
              'The forgetting curve is the pattern in which memory for new information drops quickly at first and then more slowly. Hermann Ebbinghaus described it in 1885 using lists of nonsense syllables.',
              'Interference is a type of forgetting caused by other memories getting in the way. Proactive interference happens when old learning disrupts new learning; retroactive interference happens when new learning disrupts old memories.',
              'Retrieval failure is a type of forgetting that happens when information is stored but cannot be accessed without the right cue.',
            ],
          },
          {
            title: 'Strengthening memories',
            blocks: [
              'The testing effect is the finding that practising retrieval strengthens memory more than rereading does. It is the most important idea in this unit and will be on the exam.',
              'Spaced repetition is the practice of reviewing material at increasing intervals to counter the forgetting curve. For example, reviewing a term after one day, then three days, then a week.',
              'Interleaving is the practice of mixing different topics or problem types within one study session.',
              {
                intro: 'To study for an exam with retrieval practice, follow these steps:',
                steps: [
                  'Read a section once to understand it.',
                  'Close the book and write down everything you remember.',
                  'Check your notes against the source and mark what you missed.',
                  'Review the missed items again after a delay of a day or more.',
                ],
              },
            ],
          },
        ],
      },
      {
        title: 'Learning',
        lessons: [
          {
            title: 'Classical conditioning',
            blocks: [
              'Classical conditioning is a type of learning in which a neutral stimulus becomes associated with a stimulus that naturally produces a response. Ivan Pavlov showed that dogs learned to salivate at a sound that had been paired with food.',
              'An unconditioned stimulus is a stimulus that triggers a response without any learning, such as food causing salivation.',
              'A conditioned stimulus is a previously neutral stimulus that triggers a response after being paired with an unconditioned stimulus.',
              'Extinction is the weakening of a conditioned response when the conditioned stimulus is repeatedly presented without the unconditioned stimulus.',
            ],
          },
          {
            title: 'Operant conditioning',
            blocks: [
              'Operant conditioning is a type of learning in which behaviour is shaped by its consequences. B. F. Skinner studied it with animals in a conditioning chamber.',
              'Reinforcement is any consequence that makes a behaviour more likely to happen again. Positive reinforcement adds something pleasant; negative reinforcement removes something unpleasant.',
              'Punishment is any consequence that makes a behaviour less likely to happen again. For example, a late fee is a punishment intended to reduce late returns.',
              'Remember that negative reinforcement is not punishment: it increases a behaviour by removing something unpleasant, such as buckling a seat belt to stop a warning beep.',
            ],
          },
        ],
      },
    ],
    practice: [
      { q: 'Roughly how many items can short-term memory hold?', a: 'About seven, plus or minus two' },
      { q: 'Learning Spanish makes it harder to remember the French you learned earlier. What kind of interference is this?', a: 'Retroactive interference' },
      { q: 'A driver buckles a seat belt to stop a beeping alarm. Is this positive reinforcement, negative reinforcement or punishment?', a: 'Negative reinforcement' },
      { q: 'Which is more effective for long-term retention: rereading or retrieval practice?', a: 'Retrieval practice (the testing effect)' },
    ],
  },

  {
    file: 'general-chemistry.pdf',
    subject: 'Chemistry',
    short: 'CHEM 101 - General Chemistry',
    title: 'General Chemistry: Atoms, Bonds and Reactions',
    subtitle: 'CHEM 101 course notes. Atomic structure, chemical bonding and stoichiometry.',
    objectives: [
      'Students will be able to describe the structure of an atom.',
      'Students will be able to predict whether a bond is ionic or covalent.',
      'Students will be able to balance a chemical equation.',
      'Students will be able to convert between mass and moles.',
    ],
    units: [
      {
        title: 'Atomic Structure',
        lessons: [
          {
            title: 'Subatomic particles',
            blocks: [
              'An atom is the smallest unit of an element that keeps the chemical properties of that element.',
              'A proton is a positively charged particle in the nucleus of an atom. The atomic number is the number of protons in the nucleus, and it identifies the element.',
              'A neutron is an uncharged particle in the nucleus of an atom.',
              'An electron is a negatively charged particle that occupies the space around the nucleus. Electrons have about 1/1836 the mass of a proton.',
              'An isotope is an atom of an element with a different number of neutrons. For example, carbon-12 and carbon-14 are isotopes of carbon: both have 6 protons, but carbon-14 has 8 neutrons.',
            ],
          },
          {
            title: 'Electrons and the periodic table',
            blocks: [
              'Valence electrons are the electrons in the outermost shell of an atom. They determine how the atom bonds.',
              'The octet rule is the tendency of atoms to gain, lose or share electrons until they have eight valence electrons.',
              'Electronegativity is a measure of how strongly an atom attracts shared electrons in a bond. Fluorine has the highest electronegativity of any element.',
            ],
          },
        ],
      },
      {
        title: 'Chemical Bonding',
        lessons: [
          {
            title: 'Ionic and covalent bonds',
            blocks: [
              'An ionic bond is the attraction between oppositely charged ions formed when electrons are transferred from one atom to another. For example, sodium chloride (NaCl) forms when sodium gives an electron to chlorine.',
              'A covalent bond is a bond in which two atoms share one or more pairs of electrons. For example, the two hydrogen atoms in H2 share a pair of electrons.',
              'A polar covalent bond is a covalent bond in which electrons are shared unequally because the atoms differ in electronegativity. The O-H bonds in water are polar covalent bonds.',
              'Remember that a large electronegativity difference gives an ionic bond, and a small or zero difference gives a covalent bond.',
            ],
          },
          {
            title: 'Molecules and compounds',
            blocks: [
              'A molecule is a group of two or more atoms held together by covalent bonds.',
              'A compound is a substance made of two or more different elements chemically combined in a fixed ratio. Water is a compound; oxygen gas (O2) is a molecule but not a compound.',
            ],
          },
        ],
      },
      {
        title: 'Reactions and Stoichiometry',
        lessons: [
          {
            title: 'Balancing equations',
            blocks: [
              'A chemical equation is a written representation of a reaction that shows reactants on the left and products on the right.',
              'The law of conservation of mass is the principle that matter is neither created nor destroyed in a chemical reaction. It is the reason equations must be balanced, and it will be on the exam.',
              {
                intro: 'To balance a chemical equation, follow these steps:',
                steps: [
                  'Write the unbalanced equation with correct formulas.',
                  'Count the atoms of each element on both sides.',
                  'Add coefficients to balance one element at a time, leaving hydrogen and oxygen for last.',
                  'Check that every element has the same count on both sides.',
                ],
              },
              'For example, H2 + O2 = H2O balances to 2 H2 + O2 = 2 H2O.',
            ],
          },
          {
            title: 'The mole',
            blocks: [
              'The mole is the unit that counts particles in chemistry. One mole contains 6.022 x 10^23 particles, a number called Avogadro\'s number.',
              'Molar mass is the mass of one mole of a substance in grams per mole. For example, the molar mass of water is about 18 g/mol.',
              { formula: 'moles = mass (g) / molar mass (g/mol)' },
            ],
          },
        ],
      },
    ],
    practice: [
      { q: 'How many neutrons does carbon-14 have?', a: '8' },
      { q: 'Balance the equation H2 + O2 = H2O.', a: '2 H2 + O2 = 2 H2O' },
      { q: 'How many moles are in 36 g of water?', a: '2 moles' },
      { q: 'Is the bond in NaCl ionic or covalent?', a: 'Ionic' },
    ],
  },

  {
    file: 'microeconomics.pdf',
    subject: 'Economics',
    short: 'ECON 101 - Principles of Microeconomics',
    title: 'Principles of Microeconomics',
    subtitle: 'ECON 101 lecture notes. Scarcity, supply and demand, and market structures.',
    objectives: [
      'Students will be able to explain scarcity and opportunity cost.',
      'Students will be able to use supply and demand to predict price changes.',
      'Students will be able to calculate price elasticity of demand.',
      'Students will be able to compare perfect competition and monopoly.',
    ],
    units: [
      {
        title: 'Thinking Like an Economist',
        lessons: [
          {
            title: 'Scarcity and choice',
            blocks: [
              'Scarcity is the condition in which wants are unlimited but the resources to satisfy them are limited. Every economic question starts from scarcity.',
              'Opportunity cost is the value of the next best alternative given up when a choice is made. For example, the opportunity cost of studying tonight might be the wages from a shift you could have worked.',
              'The production possibilities frontier is a curve showing the maximum combinations of two goods an economy can produce with its resources.',
            ],
          },
          {
            title: 'Thinking at the margin',
            blocks: [
              'Marginal analysis is the practice of comparing the additional benefit and the additional cost of one more unit of an activity.',
              'Marginal cost is the extra cost of producing one more unit of output.',
              'A rational decision maker keeps doing an activity as long as its marginal benefit is greater than its marginal cost.',
            ],
          },
        ],
      },
      {
        title: 'Supply and Demand',
        lessons: [
          {
            title: 'Markets and equilibrium',
            blocks: [
              'The law of demand is the principle that, other things equal, the quantity demanded of a good falls as its price rises.',
              'The law of supply is the principle that, other things equal, the quantity supplied of a good rises as its price rises.',
              'Equilibrium is the price and quantity at which the quantity demanded equals the quantity supplied. It is the most important idea in this unit and will be on the exam.',
              'A shortage is a situation in which quantity demanded exceeds quantity supplied at the current price. A surplus is the opposite: quantity supplied exceeds quantity demanded.',
            ],
          },
          {
            title: 'Shifts and elasticity',
            blocks: [
              {
                intro: 'To predict the effect of an event on a market, follow these steps:',
                steps: [
                  'Decide whether the event shifts the demand curve, the supply curve, or both.',
                  'Decide whether the curve shifts to the right or to the left.',
                  'Find the new equilibrium where the curves cross.',
                  'Compare the new equilibrium price and quantity with the old ones.',
                ],
              },
              'For example, a frost that destroys orange crops shifts supply to the left, so the price of orange juice rises and the quantity sold falls.',
              'Price elasticity of demand is a measure of how much quantity demanded responds to a change in price. Demand is elastic when the value is greater than 1 and inelastic when it is less than 1.',
              { formula: 'Elasticity = % change in quantity demanded / % change in price' },
            ],
          },
        ],
      },
      {
        title: 'Market Structures',
        lessons: [
          {
            title: 'Perfect competition',
            blocks: [
              'Perfect competition is a market structure with many firms selling identical products, with no single firm able to influence the price.',
              'A price taker is a firm that must accept the market price because it is too small to affect it. Wheat farmers are a common example of price takers.',
            ],
          },
          {
            title: 'Monopoly',
            blocks: [
              'A monopoly is a market structure in which a single firm is the only seller of a product with no close substitutes.',
              'A barrier to entry is anything that makes it hard for new firms to enter a market, such as patents, high start-up costs or government licences.',
              'Remember that a monopoly is a price maker, not a price taker: it chooses its price, but it still faces the downward-sloping demand curve.',
            ],
          },
        ],
      },
    ],
    practice: [
      { q: 'You skip a $60 concert to work a shift paying $80. What is the opportunity cost of working?', a: 'The concert you gave up' },
      { q: 'The price of a good rises 10% and quantity demanded falls 20%. What is the price elasticity of demand?', a: '2 (elastic)' },
      { q: 'At the current price, quantity demanded is greater than quantity supplied. Is this a shortage or a surplus?', a: 'A shortage' },
      { q: 'A frost destroys much of the orange crop. What happens to the price of orange juice?', a: 'It rises' },
    ],
  },
];
