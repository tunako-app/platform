import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { type AuthUser, CurrentUser } from '@tunako-poc/server';
import { type Task, TasksService } from './tasks.service';

@Controller('tasks')
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<Task[]> {
    return this.tasks.list(user);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: unknown): Promise<Task> {
    return this.tasks.create(user, body);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<Task> {
    return this.tasks.get(user, id);
  }

  @Post(':id/complete')
  @HttpCode(200)
  complete(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<Task> {
    return this.tasks.complete(user, id);
  }
}
