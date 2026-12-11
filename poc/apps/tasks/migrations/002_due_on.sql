-- A task may have a due day: a calendar date, not an instant.
ALTER TABLE tasks ADD COLUMN due_on date;
