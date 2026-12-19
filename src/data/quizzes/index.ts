import type { SeedQuizBundle } from '@/types/portal';
import { gitQuiz01 } from './git-01';
import { gitQuiz02 } from './git-02';
import { gitQuiz03 } from './git-03';
import { promptQuiz01 } from './prompt-01';
import { promptQuiz02 } from './prompt-02';
import { promptQuiz03 } from './prompt-03';

export const PREBUILT_QUIZ_BUNDLES: SeedQuizBundle[] = [
  gitQuiz01,
  gitQuiz02,
  gitQuiz03,
  promptQuiz01,
  promptQuiz02,
  promptQuiz03,
];

export const ALL_PREBUILT_QUESTIONS = PREBUILT_QUIZ_BUNDLES.flatMap((bundle) => bundle.questions);

export function getPrebuiltQuizBundle(quizId: string): SeedQuizBundle | undefined {
  return PREBUILT_QUIZ_BUNDLES.find((b) => b.quiz.id === quizId);
}
