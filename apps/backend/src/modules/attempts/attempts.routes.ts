import { RoleName } from "@prisma/client";
import { Request, Response, Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../common/asyncHandler.js";
import { sendSuccess } from "../../common/response.js";
import { requireAuth, requireRoles } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import {
  getAttemptDetails,
  reEvaluateAttempt,
  startAssessmentAttempt,
  submitAssessmentAttempt
} from "./attempts.service.js";

const router = Router();

const submitAttemptSchema = z.object({
  clientSubmissionId: z.string().min(4).max(120).optional(),
  answers: z
    .array(
      z.object({
        questionId: z.string().uuid(),
        selectedOptionIds: z.array(z.string().uuid())
      })
    )
    .default([])
});

router.post(
  "/assessments/:id/attempts",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const result = await startAssessmentAttempt(
      req.params.id!,
      req.user!,
      res.locals.requestId
    );
    sendSuccess(res, result, 201);
  })
);

router.get(
  "/attempts/:id",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const result = await getAttemptDetails(req.params.id!, req.user!);
    sendSuccess(res, result);
  })
);

router.post(
  "/attempts/:id/submit",
  requireAuth,
  validateBody(submitAttemptSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await submitAssessmentAttempt(
      req.params.id!,
      req.body,
      req.user!,
      res.locals.correlationId
    );
    sendSuccess(res, result);
  })
);

router.post(
  "/attempts/:id/re-evaluate",
  requireAuth,
  requireRoles(RoleName.INSTRUCTOR, RoleName.ASSESSOR, RoleName.ADMIN),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await reEvaluateAttempt(
      req.params.id!,
      req.user!,
      res.locals.correlationId
    );
    sendSuccess(res, result);
  })
);

export const attemptsRouter = router;
