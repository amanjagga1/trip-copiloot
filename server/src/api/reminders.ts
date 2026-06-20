import { Router } from 'express';
import type { AddReminderRequest } from '@trip-engine/shared';
import {
  addReminder,
  listReminders,
  deactivateReminder,
  deleteReminder,
} from '../services/remindersService.js';

export const remindersRouter = Router();

remindersRouter.post('/:tripId/reminders', async (req, res) => {
  try {
    const reminder = await addReminder(req.params.tripId, req.body as AddReminderRequest);
    res.status(201).json(reminder);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

remindersRouter.get('/:tripId/reminders', async (req, res) => {
  try {
    const reminders = await listReminders(req.params.tripId);
    res.json(reminders);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

remindersRouter.patch('/:tripId/reminders/:reminderId/deactivate', async (req, res) => {
  try {
    await deactivateReminder(req.params.tripId, req.params.reminderId);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

remindersRouter.delete('/:tripId/reminders/:reminderId', async (req, res) => {
  try {
    await deleteReminder(req.params.tripId, req.params.reminderId);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});
